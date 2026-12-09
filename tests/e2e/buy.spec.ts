import { expect, test } from '@playwright/test';
import { createBuy, exchangeAddress } from '@/core/buy';
import { parseContract } from '@/core/contractText';
import { encodeSecret } from '@/core/secret';
import type { BuyRecord } from '@/core/types';
import { initSdk, makeBackup } from '../helpers';
import { Kox, newFolder, removeFolders } from './driver';

const SELLER = 'kaspatest:qrrqglu5g8kh6mfsg4qxa9wq0nv9cauwfwxw70984wkqnw2uwz0w2s4hfa0l0';
const PASSWORD = 'buyer password';
const HOUR = 3_600_000;
let kox: Kox;
const profile = newFolder();

/** A purchase in a later state, as the user would restore it from a backup. */
async function backupOf(change: Partial<BuyRecord>, description: string, createdHoursAgo = 1) {
  const form = { sellerAddress: SELLER, amount: '2.5', expiryDays: '1', description };
  const { record, secrets } = createBuy(form, 'testnet-10', Date.now() - createdHoursAgo * HOUR);
  const contractUtxo = { transactionId: 'ab'.repeat(32), index: 0, amountSompi: '250000000', blockDaaScore: '1000' };
  const full: BuyRecord = { ...record, backupConfirmed: true, contractUtxo, ...change };
  return { record: full, secrets, text: await makeBackup(full, secrets, PASSWORD) };
}

test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  initSdk();
  kox = await Kox.start(profile);
  await kox.page.setViewportSize({ width: 360, height: 740 });
  await kox.setPassword(PASSWORD);
  await kox.useUnreachableNode();
});
test.afterAll(async () => {
  await kox?.app.close().catch(() => undefined);
  removeFolders();
});

const shot = async (name: string) => {
  await kox.checkPage();
  await kox.page.screenshot({ path: `test-results/${name}.png`, fullPage: true });
};

test('checks the form', async () => {
  await kox.link('Buy').click();
  await kox.field("Seller's address").fill('kaspa:wrong');
  await kox.field('Amount in KAS').fill('1,5');
  await kox.field('Days until expiry (1 to 30)').fill('31');
  await kox.button('Create').click();
  await expect(kox.page.getByRole('alert')).toHaveCount(3);
  await shot('buy-form');
});

test('shows the address only after the backup', async () => {
  const { page } = kox;
  await kox.field("Seller's address").fill(SELLER);
  await kox.field('Amount in KAS').fill('2.5');
  await kox.field('Days until expiry (1 to 30)').fill('5');
  await kox.field('Description (optional)').fill('Old radio');
  await kox.button('Create').click();
  await expect(kox.region('Save the backup first')).toBeVisible();
  await expect(page.getByTestId('contract-address')).toHaveCount(0);
  await expect(page.getByText('kaspatest:')).toHaveCount(0);
  await expect(kox.button('Continue')).toHaveCount(0);
  await kox.region('Save the backup first').getByLabel('Password', { exact: true }).fill(PASSWORD);
  await kox.button('Create backup').click();
  await expect(kox.button('Continue')).toBeDisabled();
  await page.getByLabel('I saved the backup').check();
  await shot('buy-backup');
  await kox.button('Continue').click();
  await expect(page.getByTestId('contract-address')).toHaveText(/^kaspatest:p[a-z0-9]+$/); // p: script address
  await expect(page.getByTestId('amount')).toHaveText('2.5 KAS');
  await expect(page.getByRole('img', { name: 'Contract address' })).toBeVisible();
  await expect(page.getByText('The node could not be reached.')).toBeVisible({ timeout: 30_000 });
  await shot('buy-pay');
});

test('keeps the purchase after a restart', async () => {
  const address = await kox.page.getByTestId('contract-address').innerText();
  await kox.kill();
  kox = await Kox.start(profile);
  await kox.page.setViewportSize({ width: 360, height: 740 });
  await kox.unlock(PASSWORD);
  await kox.page.getByRole('link', { name: /Old radio/ }).click();
  await expect(kox.page.getByTestId('contract-address')).toHaveText(address);
});

test('cancels a purchase without deleting it', async () => {
  await kox.button('Cancel exchange').click();
  await kox.button('I have not paid, cancel it').click();
  await expect(kox.page.getByText('Do not pay to its address.')).toBeVisible();
  await expect(kox.page.getByTestId('contract-address')).toHaveCount(0);
  await kox.link('Back').click();
  await expect(kox.page.getByRole('link', { name: /Old radio/ })).toContainText('Cancelled');
});

test('gives the contract text to the buyer once it is paid, without the secret', async () => {
  const { record, secrets, text } = await backupOf({ state: 'FUNDED' }, 'Paid lamp');
  await kox.restore(text, PASSWORD);
  const contract = await kox.field('Contract text').inputValue();
  const parsed = parseContract(contract);
  expect(parsed).toMatchObject({ ok: true, value: { amountSompi: '250000000', contractAddress: exchangeAddress(record) } });
  const decoded = Buffer.from(contract.split('.')[1], 'base64url').toString();
  expect(decoded).toContain(record.terms!.secretHash);
  for (const value of [secrets.secret!, secrets.privateKey]) expect(decoded).not.toContain(value);
  await shot('buy-funded');

  await kox.link('Reveal the secret').click();
  await expect(kox.heading('Reveal the secret')).toBeVisible();
  const { page } = kox;
  await kox.field('Password').fill(PASSWORD);
  await expect(kox.button('Show the secret')).toBeDisabled(); // not before the confirmation
  await page.getByLabel('I am with the seller and have inspected the item').check();
  await kox.field('Password').fill('not the password');
  await kox.button('Show the secret').click();
  await expect(page.getByRole('alert')).toContainText('Wrong password.');
  await expect(page.getByTestId('secret')).toHaveCount(0);

  await kox.field('Password').fill(PASSWORD);
  await kox.button('Show the secret').click();
  await expect(page.getByTestId('secret')).toHaveText(encodeSecret(secrets.secret!));
  await expect(page.getByTestId('words').getByRole('listitem')).toHaveText(secrets.secretPhrase!.split(' '));
  await expect(page.getByText('Exchange secret, not a wallet recovery phrase')).toBeVisible();
  await shot('buy-secret');
  const stored = await kox.stored();
  expect(stored).toContain('SECRET_REVEALED'); // stored before the secret was shown
  for (const value of [secrets.secret!, secrets.privateKey, secrets.secretPhrase!]) expect(stored).not.toContain(value);
});

test('hides the secret in the background and after 2 minutes', async () => {
  const { page } = kox;
  const reveal = async () => {
    await page.getByLabel('I am with the seller and have inspected the item').check();
    await kox.field('Password').fill(PASSWORD);
    await kox.button('Show the secret').click();
    await expect(page.getByTestId('secret')).toBeVisible();
  };
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(page.getByTestId('secret')).toHaveCount(0);
  await page.evaluate(() => delete (document as { hidden?: boolean }).hidden);

  await page.clock.install();
  await reveal();
  await page.clock.runFor(119_000);
  await expect(page.getByTestId('secret')).toBeVisible();
  await page.clock.runFor(2_000);
  await expect(page.getByTestId('secret')).toHaveCount(0);
  await kox.link('Back').click();
  await expect(page.getByText('You revealed the secret.')).toBeVisible();
  await kox.link('Back').click();
});

test('asks for a refund address and sends nothing without a node', async () => {
  const { text } = await backupOf({ state: 'REFUND_AVAILABLE' }, 'Late chair', 30);
  await kox.restore(text, PASSWORD);
  const refund = kox.region('Refund');
  await refund.getByLabel('Your refund address').fill('kaspatest:wrong');
  await refund.getByRole('button', { name: 'Show the fee' }).click();
  await expect(refund.getByRole('alert')).toContainText('This address cannot be used.');
  await refund.getByLabel('Your refund address').fill(SELLER);
  await refund.getByRole('button', { name: 'Show the fee' }).click();
  await expect(refund.getByRole('alert')).toContainText('could not be prepared', { timeout: 30_000 });
  await expect(kox.button('Send refund')).toHaveCount(0);
  await shot('buy-refund');
});

test('deletes an exchange only with the password', async () => {
  const remove = await kox.unfold('Delete exchange');
  await expect(remove).toContainText('may still hold coins');
  await remove.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await expect(remove.getByRole('button', { name: 'Delete' })).toBeDisabled();
  await remove.getByLabel('I understand that the keys cannot be recovered').check();
  await remove.getByLabel('Password', { exact: true }).fill('not the password');
  await remove.getByRole('button', { name: 'Delete' }).click();
  await expect(remove.getByRole('alert')).toContainText('Wrong password.');
  await remove.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await remove.getByRole('button', { name: 'Delete' }).click();
  await expect(kox.heading('Exchanges')).toBeVisible();
  await expect(kox.page.getByRole('link', { name: /Late chair/ })).toHaveCount(0);
  await expect(kox.page.getByRole('link', { name: /Paid lamp/ })).toBeVisible();
  await shot('home');
});

test('follows purchases through a public Testnet 10 node', async () => {
  test.skip(!process.env.KOX_ONLINE, 'Set KOX_ONLINE=1 to run');
  test.setTimeout(180_000);
  const { page } = kox;
  await kox.link('Settings').click();
  await page.getByLabel('Automatic (public nodes)').check();
  await kox.button('Save').click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await kox.link('Back').click();

  const unpaid = await backupOf({ state: 'AWAITING_FUNDS', contractUtxo: null }, 'Unpaid clock');
  await kox.restore(unpaid.text, PASSWORD);
  const check = kox.region('Online check');
  await expect(check).toContainText(/Node\s*wss?:/, { timeout: 60_000 });
  await expect(page.getByRole('main')).toContainText('Online');
  await expect(page.getByTestId('contract-address')).toHaveText(exchangeAddress(unpaid.record));
  await shot('buy-online');
  await kox.link('Back').click();

  // Its payment does not exist. A sent no refund, so only the seller can have spent it (section 7).
  const spent = await backupOf({ state: 'FUNDED' }, 'Spent vase');
  await kox.restore(spent.text, PASSWORD);
  await expect(page.getByText('The seller collected the coins.')).toBeVisible({ timeout: 60_000 });
});
