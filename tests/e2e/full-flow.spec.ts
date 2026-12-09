import { expect, test } from '@playwright/test';
import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { initSdk } from '../helpers';
import { Simnet, SIMNET_URL } from '../simnet/simnet';
import { Kox, newFolder, removeFolders } from './driver';

const PASSWORD = 'full flow password';
let net: Simnet | null = null;
const apps: Kox[] = [];

// Run by hand: needs the private node of section 14 and KOX_SIMNET=ws://127.0.0.1:27510.
test.skip(!process.env.KOX_SIMNET, 'Set KOX_SIMNET to run');
test.afterAll(async () => {
  for (const { app } of apps) await app.close().catch(() => undefined);
  await net?.rpc.disconnect();
  removeFolders();
});

async function newUser(profile: string): Promise<Kox> {
  const kox = await Kox.start(profile);
  apps.push(kox);
  await kox.setPassword(PASSWORD);
  await kox.link('Settings').click();
  await kox.page.getByLabel('Network for new exchanges').selectOption('simnet');
  await kox.page.getByLabel('Your Kaspa node').check();
  await kox.field('Node address').fill(SIMNET_URL);
  await kox.button('Save').click();
  await expect(kox.page.getByText('Saved.')).toBeVisible();
  await kox.link('Back').click();
  return kox;
}
async function saveBackup(kox: Kox, title: string) {
  const region = kox.region(title);
  await region.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await region.getByRole('button', { name: 'Create backup' }).click();
  await region.getByLabel('I saved the backup').check();
  await region.getByRole('button', { name: 'Continue' }).click();
}

test('A buys from B, offline at the meeting', async () => {
  test.setTimeout(900_000);
  initSdk();
  net = await Simnet.connect();
  await net.mine(1_300);
  const sellerProfile = newFolder();
  const a = await newUser(newFolder());
  let b = await newUser(sellerProfile);

  await b.link('Sell').click();
  await b.field('Expected amount in KAS').fill('3');
  await b.field('Description (optional)').fill('Bicycle');
  await b.button('Create').click();
  await saveBackup(b, 'Save the backup first');

  await a.link('Buy').click();
  await a.field("Seller's address").fill(await b.page.getByTestId('temporary-address').innerText());
  await a.field('Amount in KAS').fill('3');
  await a.button('Create').click();
  await saveBackup(a, 'Save the backup first');
  await net.pay(await a.page.getByTestId('contract-address').innerText(), 300_000_000n);
  await net.mine(100);
  await expect(a.region('Send the contract to the seller')).toBeVisible({ timeout: 60_000 });

  await b.field('Contract text').fill(await a.field('Contract text').inputValue());
  await b.button('Check the contract').click();
  await b.button('Import this contract').click();
  await b.field('Your payout address').fill(kaspa.Keypair.random().toAddress('simnet').toString());
  await b.button('Continue').click();
  await b.button('It is the same, use it').click();
  await saveBackup(b, 'Save a new backup');
  await net.mine(6_000);
  await b.button('Check now').click();
  await expect(b.region('Ready to meet')).toBeVisible({ timeout: 60_000 });

  for (const { app } of [a, b]) await app.context().setOffline(true);
  await a.link('Reveal the secret').click();
  await a.page.getByLabel('I am with the seller and have inspected the item').check();
  await expect(a.heading('Reveal the secret')).toBeVisible();
  await a.field('Password').fill(PASSWORD);
  await a.button('Show the secret').click();
  await expect(a.page.getByTestId('words').getByRole('listitem')).toHaveCount(24);
  const words = await a.page.getByTestId('words').getByRole('listitem').allInnerTexts();
  await b.link('Check the secret').click();
  await b.field('Secret as text or 24 words').fill(words.join(' '));
  await b.button('Check').click();
  await expect(b.page.getByTestId('result')).toHaveAttribute('data-color', 'green');

  await b.kill();
  b = await Kox.start(sellerProfile);
  apps.push(b);
  await a.app.context().setOffline(false);
  await b.unlock(PASSWORD);
  await b.page.getByRole('link', { name: /Sell: Bicycle/ }).click();
  await b.button('Collect coins').click();
  await expect(b.page.getByText('The coins are on their way.')).toBeVisible({ timeout: 60_000 });
  await net.mine(105);
  await expect(b.page.getByText('The coins arrived.')).toBeVisible({ timeout: 60_000 });
  await a.button('Hide').click();
  await a.link('Back').click();
  await expect(a.page.getByText('The seller collected the coins.')).toBeVisible({ timeout: 90_000 });
});
