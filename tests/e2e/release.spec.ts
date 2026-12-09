import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { Kox, newFolder, removeFolders } from './driver';

const PASSWORD = 'release password';
const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
const profile = newFolder();
let kox: Kox;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  kox = await Kox.start(profile);
  await kox.page.setViewportSize({ width: 360, height: 740 });
});
test.afterAll(async () => {
  await kox?.app.close().catch(() => undefined);
  removeFolders();
});
const background = () => kox.page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test('has accessible pages before and after the password is set', async () => {
  await expect(kox.heading('Set a password')).toBeFocused();
  await kox.checkPage();
  await kox.setPassword(PASSWORD);
  await kox.link('Settings').click();
  await expect(kox.page.getByLabel('Network for new exchanges')).toHaveValue('mainnet');
  await expect(kox.page.getByText('Real KAS will be used.')).toBeVisible();
  await kox.link('Back').click();
  await kox.useUnreachableNode();
  await kox.checkPage();
  for (const [link, title] of [['Buy', 'New purchase'], ['Sell', 'New sale'], ['Restore backup', 'Restore backup'], ['Settings', 'Settings']] as const) {
    await kox.link(link).click();
    await expect(kox.heading(title)).toBeFocused();
    await expect(kox.page).toHaveTitle(`${title} - Kaspa Offline Exchange`);
    await kox.checkPage();
    if (title !== 'Settings') await kox.link('Back').click();
  }
  await kox.link('Platform check').click();
  await expect(kox.heading('Platform check')).toBeFocused();
  await kox.checkPage();
  await kox.link('Back').click();
});

test('keeps the chosen theme, whatever the system uses', async () => {
  await kox.page.emulateMedia({ colorScheme: 'dark' });
  const light = await background();
  await kox.link('Settings').click();
  await kox.page.getByLabel('Dark').check();
  await expect.poll(background).not.toBe(light);
  const dark = await background();
  await expect(kox.page.getByLabel('Dark')).toBeFocused();
  await kox.page.screenshot({ path: 'test-results/settings-dark.png', fullPage: true });

  // Saving the connection must not bring the old theme back.
  await kox.button('Save').click();
  await expect(kox.page.getByText('Saved.')).toBeVisible();

  await kox.app.close();
  kox = await Kox.start(profile);
  await kox.page.emulateMedia({ colorScheme: 'light' });
  await expect(kox.heading('Unlock')).toBeVisible();
  expect(await background()).toBe(dark);
  await kox.checkPage();
  await kox.unlock(PASSWORD);
  await kox.link('Settings').click();
  await kox.page.getByLabel('Light').check();
  await expect.poll(background).toBe(light);
});

test('names the versions of the app, the SDK and the engine', async () => {
  const about = kox.region('About');
  await expect(about).toContainText(`v${version}`);
  await expect(about).toContainText('v2.1.0');
  await expect(about).toContainText('v0.2.0, kaspa-txscript 2.2.0');
});

test('can be used with the keyboard alone', async () => {
  await kox.link('Back').click();
  await expect(kox.heading('Exchanges')).toBeFocused();
  await kox.page.keyboard.press('Tab');
  const focused = kox.page.locator(':focus');
  expect(await focused.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid');
  for (let i = 0; i < 10 && (await focused.innerText()) !== 'Settings'; i++) await kox.page.keyboard.press('Tab');
  await kox.page.keyboard.press('Enter');
  await expect(kox.heading('Settings')).toBeFocused();
});
