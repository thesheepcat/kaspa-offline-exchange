import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { Kox, newFolder, removeFolders } from './driver';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/backup-v1.json', import.meta.url), 'utf8')) as { password: string; text: string };
const FIRST = 'first device pw';
const CHANGED = 'changed password';
const SECOND = 'second device pw';
const PRIVATE_KEY = '2'.padStart(64, '0');
const MINUTE = 60_000;

let kox: Kox;
let app: ElectronApplication;
let page: Page;

async function start(profile: string) {
  kox = await Kox.start(profile);
  ({ app, page } = kox);
}
const button = (name: string) => kox.button(name);
const heading = (name: string) => kox.heading(name);
const field = (name: string) => kox.field(name);
const unlock = (password: string) => kox.unlock(password);
async function setPassword(password: string) {
  await kox.setPassword(password);
  await kox.useUnreachableNode();
}

test.describe.configure({ mode: 'serial' });
test.afterAll(async () => {
  await app?.close().catch(() => undefined);
  removeFolders();
});

const firstProfile = newFolder();
let exported = '';

test('asks for a good password before anything else', async () => {
  await start(firstProfile);
  await expect(heading('Set a password')).toBeVisible();
  await field('Password').fill('123456789');
  await expect(page.getByText('Use at least 10 characters.')).toBeVisible();
  await field('Password').fill(FIRST);
  await field('Repeat the password').fill(`${FIRST}x`);
  await expect(page.getByText('The two passwords are different.')).toBeVisible();
  await expect(button('Set password')).toBeDisabled();
  // A password manager fills both fields before the page can render again.
  await page.evaluate(() => {
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;
    for (const input of document.querySelectorAll('input[type=password]')) {
      value.set!.call(input, 'filled by a manager');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await expect(field('Password')).toHaveValue('filled by a manager');
  await expect(field('Repeat the password')).toHaveValue('filled by a manager');
  await setPassword(FIRST);
});

test('restores a backup from a file', async () => {
  await page.getByRole('link', { name: 'Restore backup' }).click();
  const file = { name: 'backup.txt', mimeType: 'text/plain', buffer: Buffer.from(`${fixture.text}\n`) };
  await page.getByLabel('Open a backup file').setInputFiles(file);
  await field('Password used when the backup was made').fill(FIRST);
  await button('Restore').click();
  await expect(page.getByRole('alert')).toContainText('Wrong password');
  await field('Password used when the backup was made').fill(fixture.password);
  await button('Restore').click();
  await expect(heading('Sell')).toBeVisible();
  await expect(page.getByText('Secret verified')).toBeVisible();
});

test('asks for the password again before it shows the key', async () => {
  const key = await kox.unfold('Private key');
  await key.getByLabel('Password', { exact: true }).fill('wrong password');
  await key.getByRole('button', { name: 'Show private key' }).click();
  await expect(key.getByRole('alert')).toContainText('Wrong password.');
  await expect(page.getByTestId('private-key')).toHaveCount(0);
  await key.getByLabel('Password', { exact: true }).fill(FIRST);
  await key.getByRole('button', { name: 'Show private key' }).click();
  await expect(page.getByTestId('private-key')).toHaveText(PRIVATE_KEY);
  await expect(key).toContainText('A regular wallet cannot use this key');
  await button('Hide').click();
  await expect(page.getByTestId('private-key')).toHaveCount(0);
});

test('keeps nothing private in readable storage', async () => {
  const stored = await kox.stored();
  expect(stored).toContain('kox_private_');
  for (const text of [PRIVATE_KEY, '42'.repeat(32), FIRST, fixture.password]) expect(stored).not.toContain(text);
});

test('offers no exchange action when the engine cannot be loaded', async () => {
  const engineFile = /kaspa_txscript_engine_bg.*\.wasm/;
  let blocked = 0;
  await page.route(engineFile, (route) => {
    blocked++;
    return route.abort();
  });
  await page.reload();
  await unlock(FIRST);
  await expect(page.getByText('The verification engine could not be loaded.')).toBeVisible();
  expect(blocked).toBeGreaterThan(0);
  for (const path_ of ['buy', 'sell']) {
    await page.evaluate((target) => (location.hash = `#/${target}`), path_);
    await expect(heading('Exchanges')).toBeVisible();
  }
  await expect(kox.link('Buy')).toHaveCount(0);
  await expect(kox.link('Sell')).toHaveCount(0);
  await page.getByRole('link', { name: /Sell: Bicycle/ }).click();
  await expect(page.getByText('this exchange cannot continue here')).toBeVisible();
  await page.unroute(engineFile);
  await page.reload();
  await unlock(FIRST);
  await expect(page.getByText('The verification engine could not be loaded.')).toHaveCount(0);
});

test('offers Mainnet, but not as the default', async () => {
  await page.evaluate(() => (location.hash = '#/settings'));
  const network = page.getByLabel('Network for new exchanges');
  await expect(network).toHaveValue('testnet-10');
  await network.selectOption('mainnet');
  await expect(page.getByText('Real KAS will be used.')).toBeVisible();
  if (process.env.KOX_ONLINE) {
    await page.getByLabel('Automatic (public nodes)').check();
    await button('Test connection').click();
    await expect(page.getByText('The node can be used.')).toBeVisible({ timeout: 60_000 });
  }
  await kox.link('Back').click(); // not saved
  await page.getByRole('link', { name: /Sell: Bicycle/ }).click();
});

test('changes the password', async () => {
  await page.getByRole('link', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Settings' }).click();
  await field('Current password').fill(FIRST);
  await field('New password').fill(CHANGED);
  await field('Repeat the password').fill(CHANGED);
  await button('Change password').click();
  await expect(page.getByText('The password was changed.')).toBeVisible();
  await button('Lock now').click();
  await unlock(FIRST);
  await expect(page.getByRole('alert')).toContainText('Wrong password.');
  await unlock(CHANGED);
  await expect(heading('Settings')).toBeVisible();
});

test('saves a backup file', async () => {
  await page.getByRole('link', { name: 'Back' }).click();
  await page.getByRole('link', { name: /Sell: Bicycle/ }).click();
  const backup = await kox.unfold('Backup');
  await backup.getByLabel('Password', { exact: true }).fill(CHANGED);
  await backup.getByRole('button', { name: 'Create backup' }).click();
  exported = await backup.getByLabel('Backup text').inputValue();
  expect(exported).toMatch(/^KOXB1\./);

  // Choose the path here instead of in the system dialog.
  const target = path.join(newFolder(), 'saved.txt');
  const done = app.evaluate(
    ({ session }, file) =>
      new Promise<string>((resolve) => {
        session.defaultSession.once('will-download', (_event, item) => {
          item.setSavePath(file);
          item.once('done', (_done, state) => resolve(state));
        });
      }),
    target,
  );
  await backup.getByRole('button', { name: 'Save file' }).click();
  expect(await done).toBe('completed');
  expect(readFileSync(target, 'utf8')).toBe(exported);
  const before = await app.evaluate(({ clipboard }) => clipboard.readText());
  try {
    await backup.getByRole('button', { name: 'Copy' }).click();
    await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(exported);
  } finally {
    await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), before); // it is the developer's own clipboard
  }
});

test('asks before replacing an exchange', async () => {
  await page.getByRole('link', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Restore backup' }).click();
  await page.getByLabel('Paste the backup text').fill(exported);
  await field('Password used when the backup was made').fill(CHANGED);
  await button('Restore').click();
  await expect(heading('This exchange is already on this device')).toBeVisible();
  await page.screenshot({ path: 'test-results/replace.png', fullPage: true });
  await button('Replace with the backup').click();
  await expect(heading('Sell')).toBeVisible();
});

test('locks after 15 minutes without activity, also on the platform check', async () => {
  await page.getByRole('link', { name: 'Back' }).click();
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: 'Platform check' }).click();
  await page.clock.install();
  await page.getByRole('link', { name: 'Back' }).click(); // activity, and the timers now use the test clock
  await page.reload();
  await unlock(CHANGED);
  await expect(heading('Exchanges')).toBeVisible();
  await page.clock.runFor(14 * MINUTE);
  await expect(heading('Exchanges')).toBeVisible();
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('link', { name: 'Platform check' }).click();
  await page.clock.runFor(14 * MINUTE);
  await page.evaluate(() => (location.hash = '#/settings'));
  await expect(heading('Settings')).toBeVisible();
  await page.evaluate(() => (location.hash = '#/platform-check'));
  await page.clock.runFor(MINUTE + 5_000);
  await page.evaluate(() => (location.hash = '#/settings'));
  await expect(heading('Unlock')).toBeVisible();
});

test('is locked after a restart and keeps the exchange', async () => {
  await app.close();
  await start(firstProfile);
  await expect(heading('Unlock')).toBeVisible();
  await unlock(CHANGED);
  await expect(page.getByRole('link', { name: /Sell: Bicycle/ })).toBeVisible();
});

test('restores the exported backup on a clean device', async () => {
  await app.close();
  await start(newFolder());
  await setPassword(SECOND);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByRole('link', { name: 'Restore backup' }).click();
  await page.getByLabel('Paste the backup text').fill(exported);
  await field('Password used when the backup was made').fill(CHANGED);
  await button('Restore').click();
  await expect(page.getByText('Secret verified')).toBeVisible();
  await (await kox.unfold('Private key')).getByLabel('Password', { exact: true }).fill(SECOND);
  await button('Show private key').click();
  await expect(page.getByTestId('private-key')).toHaveText(PRIVATE_KEY);
  await kox.checkPage();
  await page.screenshot({ path: 'test-results/exchange-360.png', fullPage: true });
});
