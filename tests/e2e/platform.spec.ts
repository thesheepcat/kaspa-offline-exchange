import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import QRCode from 'qrcode';

// Optional: KOX_NODE=<LAN address of a Testnet 10 node>, KOX_ELECTRON=<packaged executable>, KOX_ONLINE=1
const { KOX_NODE, KOX_ELECTRON, KOX_ONLINE } = process.env;
const QR_TEXT = 'KOX camera test';

/** One grey-scale video frame with a QR code, as the input of Chromium's fake camera. */
function cameraFrame(text: string): Buffer {
  const [width, height, scale] = [640, 480, 10];
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const left = Math.floor((width - modules.size * scale) / 2);
  const top = Math.floor((height - modules.size * scale) / 2);
  const luma = Buffer.alloc(width * height, 235);
  for (let y = 0; y < modules.size * scale; y++) {
    for (let x = 0; x < modules.size * scale; x++) {
      if (modules.get(Math.floor(y / scale), Math.floor(x / scale))) luma[(top + y) * width + left + x] = 16;
    }
  }
  return Buffer.concat([
    Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\nFRAME\n`),
    luma,
    Buffer.alloc((width * height) / 2, 128),
  ]);
}

let app: ElectronApplication;
let page: Page;
let profile: string;
const problems: string[] = [];

test.beforeAll(async () => {
  profile = mkdtempSync(path.join(tmpdir(), 'kox-e2e-'));
  const video = path.join(profile, 'camera.y4m');
  writeFileSync(video, cameraFrame(QR_TEXT));
  const flags = [`--user-data-dir=${profile}`, '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`];
  app = await electron.launch(KOX_ELECTRON ? { executablePath: KOX_ELECTRON, args: flags } : { args: [...flags, '.'] });
  page = await app.firstWindow();
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  await page.getByRole('link', { name: 'Platform check' }).click();
});

test.afterAll(async () => {
  await app?.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); // Windows releases files late
});

const card = (name: string) => page.getByTestId(name);

test('serves the app from app://kox with a content security policy', async () => {
  expect(await page.evaluate(() => location.origin)).toBe('app://kox');
  const csp = await page.evaluate(async () => (await fetch('index.html')).headers.get('content-security-policy'));
  expect(csp).toContain("default-src 'self'");
  expect(await page.evaluate(() => typeof (globalThis as { require?: unknown }).require)).toBe('undefined');
});

test('does not serve files outside dist', async () => {
  const status = await page.evaluate(async () => (await fetch('app://kox/..%2fpackage.json')).status);
  expect(status).toBe(404);
});

test('loads the Kaspa SDK', async () => {
  await expect(card('kaspa')).toHaveAttribute('data-state', 'pass');
  await expect(card('kaspa')).toContainText('v2.1.0, contract self-test passed');
});

test('loads the verification engine', async () => {
  await expect(card('engine')).toHaveAttribute('data-state', 'pass');
  await expect(card('engine')).toContainText('v0.2.0, kaspa-txscript 2.2.0, contract self-test passed');
});

test('reads a QR code from the camera', async () => {
  await card('camera').getByRole('button').click();
  await expect(card('camera')).toHaveAttribute('data-state', 'pass', { timeout: 15_000 });
  await expect(card('camera')).toContainText(QR_TEXT);
  await expect(page.locator('video')).toHaveCount(0);
});

test('refuses the microphone', async () => {
  const result = await page.evaluate(() =>
    navigator.mediaDevices.getUserMedia({ audio: true }).then(
      () => 'allowed',
      (error: DOMException) => error.name,
    ),
  );
  expect(result).toBe('NotAllowedError');
});

test('connects to a ws:// node on the local network', async () => {
  test.skip(!KOX_NODE, 'Set KOX_NODE to run');
  await card('ownNode').getByRole('textbox').fill(KOX_NODE!);
  await card('ownNode').getByRole('button').click();
  await expect(card('ownNode')).toHaveAttribute('data-state', 'pass', { timeout: 20_000 });
  await expect(card('ownNode')).toContainText('testnet-10');
});

test('reports an unreachable node as failed', async () => {
  await card('ownNode').getByRole('textbox').fill('127.0.0.1:1');
  await card('ownNode').getByRole('button').click();
  await expect(card('ownNode')).toHaveAttribute('data-state', 'fail', { timeout: 20_000 });
  problems.length = 0; // the browser logs the refused connection
});

test('connects through the public resolver', async () => {
  test.skip(!KOX_ONLINE, 'Set KOX_ONLINE=1 to run');
  test.setTimeout(220_000);
  for (let i = 0; i < 5; i++) {
    await card('resolver').getByRole('button').click();
    await expect(card('resolver')).toHaveAttribute('data-state', 'pass', { timeout: 40_000 });
    await expect(card('resolver')).toContainText('synced: true, UTXO index: true');
  }
  problems.length = 0; // the browser logs each resolver host that is down
});

test('logs no errors', async () => {
  await page.screenshot({ path: 'test-results/platform.png', fullPage: true });
  expect(problems).toEqual([]);
});
