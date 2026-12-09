import { expect, test } from '@playwright/test';
import { contractPayload, createBuy } from '@/core/buy';
import { encodeContract } from '@/core/contractText';
import { encodeSecret } from '@/core/secret';
import { createSell, temporaryAddress, withContract } from '@/core/sell';
import type { SellRecord } from '@/core/types';
import { initSdk, makeBackup } from '../helpers';
import { Kox, newFolder, removeFolders } from './driver';

const WALLET = 'kaspatest:qrunpzspjfvvxyzfx38ct7ya2g5m2vwggkpklxdsscqlzyauuqm0jaux3xvse';
const PASSWORD = 'seller password';
const HOUR = 3_600_000;
let kox: Kox;
const profile = newFolder();

/** What the buyer's app would produce for this address. */
function contractFor(sellerAddress: string, amount = '2.5', createdHoursAgo = 0) {
  const form = { sellerAddress, amount, expiryDays: '2', description: 'From the buyer' };
  const { record, secrets } = createBuy(form, 'testnet-10', Date.now() - createdHoursAgo * HOUR);
  const contractUtxo = { transactionId: 'cd'.repeat(32), index: 0, amountSompi: record.agreedAmountSompi, blockDaaScore: '1000' };
  const payload = contractPayload({ ...record, state: 'FUNDED', contractUtxo });
  return { payload, secret: secrets.secret!, phrase: secrets.secretPhrase! };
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
const saveBackup = async (title: string) => {
  const region = kox.region(title);
  await region.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await region.getByRole('button', { name: 'Create backup' }).click();
  await region.getByLabel('I saved the backup').check();
  await region.getByRole('button', { name: 'Continue' }).click();
};
const review = async (text: string) => {
  await kox.field('Contract text').fill(text);
  await kox.button('Check the contract').click();
};

test('shows the address only after the backup', async () => {
  await kox.link('Sell').click();
  await kox.field('Expected amount in KAS').fill('0');
  await kox.button('Create').click();
  await expect(kox.page.getByRole('alert')).toHaveCount(1);
  await kox.field('Expected amount in KAS').fill('2.5');
  await kox.button('Create').click();
  await expect(kox.region('Save the backup first')).toBeVisible();
  await expect(kox.page.getByTestId('temporary-address')).toHaveCount(0);
  await saveBackup('Save the backup first');
  await expect(kox.page.getByTestId('temporary-address')).toHaveText(/^kaspatest:q/);
  await shot('sell-address');
});

test('refuses contracts that are damaged, changed or for someone else', async () => {
  const address = await kox.page.getByTestId('temporary-address').innerText();
  const { payload } = contractFor(address);
  const text = encodeContract(payload);
  await review(text.slice(0, -20));
  await expect(kox.page.getByRole('alert')).toContainText('incomplete or damaged');
  await review('hello');
  await expect(kox.page.getByRole('alert')).toContainText('not a contract text');

  const cases: [string, string][] = [
    [encodeContract(contractFor(WALLET).payload), 'not for this exchange'],
    [encodeContract({ ...payload, refundPubKey: payload.recipientPubKey }), 'The contract was changed'],
    [encodeContract(contractFor(address, '2.5', 49).payload), 'has expired'],
  ];
  for (const [bad, message] of cases) {
    await review(bad);
    await expect(kox.page.getByRole('alert')).toContainText(message);
    await expect(kox.button('Import this contract')).toHaveCount(0);
    await kox.button('Cancel').click();
  }
});

let correct: ReturnType<typeof contractFor>;
test('imports a lower amount only after B accepts it', async () => {
  correct = contractFor(await kox.page.getByTestId('temporary-address').innerText(), '2.4');
  await review(encodeContract(correct.payload));
  await expect(kox.button('Import this contract')).toBeDisabled();
  await kox.page.getByLabel('I accept 2.4 KAS instead of 2.5 KAS').check();
  await shot('sell-review');
  await kox.button('Import this contract').click();
  await expect(kox.region('Not ready to meet')).toContainText('Contract confirmed: no');
  await expect(kox.link('Check the secret')).toHaveCount(0);
});

test('asks to compare the payout address', async () => {
  const { page } = kox;
  for (const bad of ['kaspatest:wrong', correct.payload.contractAddress]) {
    await kox.field('Your payout address').fill(bad);
    await kox.button('Continue').click();
    await expect(page.getByText('This address cannot be used.')).toBeVisible();
  }
  await kox.field('Your payout address').fill(`${WALLET}?amount=7`);
  await kox.button('Continue').click();
  await expect(page.getByText('Compare the whole address')).toBeVisible();
  await expect(page.getByTestId('payout')).toHaveText(WALLET);
  await kox.button('It is the same, use it').click();
  await saveBackup('Save a new backup');
  const list = kox.region('Not ready to meet'); // never without an online check
  await expect(list).toContainText('Payout address set: yes');
  await expect(list).toContainText('Backup saved: yes');
  await shot('sell-prepare');
});

const result = () => kox.page.getByTestId('result');
const enter = async (text: string) => {
  await kox.field('Secret as text or 24 words').fill(text);
  await kox.button('Check').click();
};

test('shows red for an unconfirmed contract, even with the correct secret', async () => {
  await kox.page.evaluate(() => (location.hash += '/verify'));
  await enter(correct.phrase);
  await expect(result()).toHaveAttribute('data-color', 'red');
  await expect(result()).toContainText('Do not hand over the item');
  await expect(result()).toContainText('not confirmed');
  await expect(result()).not.toContainText('You can hand over');
  const { width, height } = await kox.page.evaluate(() => ({ width: document.documentElement.clientWidth, height: innerHeight }));
  expect(await result().boundingBox()).toEqual({ x: 0, y: 0, width, height });
  // The page behind cannot be reached, and a key pressed by accident does not close the result.
  await expect(result()).toBeFocused();
  await kox.page.keyboard.press('Enter');
  await kox.page.keyboard.press('Space');
  await expect(result()).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await kox.page.keyboard.press('Tab');
    expect(await kox.page.evaluate(() => document.activeElement?.closest('main') ?? null)).toBeNull();
  }
  await shot('sell-red');
  await kox.button('Close').click();
  await expect(kox.heading('Check the secret')).toBeFocused();
  await expect(kox.button('Check the stored secret')).toBeVisible();
  expect(await kox.stored()).not.toContain(correct.secret);
  await kox.link('Back').click();
  await kox.link('Back').click();
});

/** A confirmed sale. A restored one needs a node first, so this one is written into the app's own database. */
async function openReadySale(createdHoursAgo: number, name: string) {
  const { record, secrets } = createSell({ amount: '2.5', description: name }, 'testnet-10', Date.now());
  const contract = contractFor(temporaryAddress(record), '2.5', createdHoursAgo);
  const imported = withContract({ ...record, state: 'AWAITING_CONTRACT' }, contract.payload, false, Date.now());
  const now = Date.now();
  const ready: SellRecord = {
    ...imported,
    state: 'READY',
    backupConfirmed: true,
    destination: WALLET,
    contractUtxo: { ...imported.contractUtxo!, blockDaaScore: '1000' },
    lastCheck: { nodeUrl: 'ws://node', deviceTimeMs: now, pastMedianTimeMs: String(now - 135_000), virtualDaaScore: '9000' },
  };
  await kox.restore(await makeBackup(ready, secrets, PASSWORD), PASSWORD);
  await expect(kox.region('Not ready to meet')).toBeVisible();
  await kox.page.evaluate(async (wanted) => {
    const request = indexedDB.open('kox');
    await new Promise((resolve) => (request.onsuccess = resolve));
    const store = request.result.transaction('records', 'readwrite').objectStore('records');
    const read = store.get('kox_exchanges') as IDBRequest<string>;
    await new Promise((resolve) => (read.onsuccess = resolve));
    const data = JSON.parse(read.result) as { exchanges: { id: string }[] };
    data.exchanges = data.exchanges.map((exchange) => (exchange.id === wanted.id ? wanted : exchange));
    const write = store.put(JSON.stringify(data), 'kox_exchanges');
    await new Promise((resolve) => (write.onsuccess = resolve));
    request.result.close();
  }, ready);
  await kox.page.reload();
  await kox.unlock(PASSWORD);
  await expect(kox.heading('Sell')).toBeVisible();
  await kox.link('Check the secret').click();
  await expect(kox.heading('Check the secret')).toBeVisible();
  return contract;
}

test('shows red for wrong secrets on a confirmed contract', async () => {
  await openReadySale(0, 'Ready table');
  const other = contractFor(WALLET);
  for (const [text, reason] of [
    ['abandon abandon', 'not a complete secret'],
    [encodeSecret(other.secret), 'another exchange'],
    [other.phrase, 'Wrong secret.'],
  ]) {
    await enter(text);
    await expect(result()).toHaveAttribute('data-color', 'red');
    await expect(result()).toContainText(reason);
    await kox.button('Close').click();
  }
  await kox.link('Back').click();
  await kox.link('Back').click();
});

for (const [hoursAgo, color] of [[0, 'green'], [30, 'amber'], [43, 'red']] as const) {
  test(`verifies the secret offline: ${color}`, async () => {
    const name = `Sold ${color}`;
    const contract = await openReadySale(hoursAgo, name);
    await kox.app.context().setOffline(true);
    await enter(encodeSecret(contract.secret));
    await expect(result()).toHaveAttribute('data-color', color, { timeout: 5_000 });
    if (color === 'amber') {
      await expect(result()).not.toContainText('You can hand over the item.');
      await kox.button('I will be online in time').click();
    }
    if (color !== 'red') await expect(result()).toContainText('You can hand over the item.');
    await expect(result()).toBeFocused();
    await shot(`sell-${color}`);

    // After a crash, the coins can still be collected.
    await kox.kill();
    kox = await Kox.start(profile);
    await kox.page.setViewportSize({ width: 360, height: 740 });
    await kox.unlock(PASSWORD);
    await expect(kox.page.getByText(`Collect the coins for "${name}"`)).toBeVisible();
    await kox.page.getByRole('link', { name: new RegExp(`Sell: ${name}`) }).click();
    await expect(kox.region('Collect the coins')).toContainText(WALLET);
    await expect(kox.button('Collect coins')).toBeEnabled();
    await kox.link('Back').click();
  });
}

test('never counts an invented contract as confirmed, on a public Testnet 10 node', async () => {
  test.skip(!process.env.KOX_ONLINE, 'Set KOX_ONLINE=1 to run');
  test.setTimeout(180_000);
  const { page } = kox;
  await page.reload();
  await kox.unlock(PASSWORD);
  await page.evaluate(() => (location.hash = '#/'));
  await kox.link('Settings').click();
  await page.getByLabel('Automatic (public nodes)').check();
  await kox.button('Save').click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await kox.link('Back').click();
  await page.getByRole('link', { name: /Sell: Ready table/ }).click(); // READY in the database, but not on the network
  await expect(page.getByText('The node does not know this contract.')).toBeVisible({ timeout: 60_000 });
  await expect(kox.region('Not ready to meet')).toContainText('Contract confirmed: no');
  await expect(kox.link('Check the secret')).toHaveCount(0);
});
