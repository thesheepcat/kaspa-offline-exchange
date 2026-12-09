import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recipientKeyFromAddress } from '@/core/addresses';
import { contractPayload, createBuy } from '@/core/buy';
import { isConsistent, isExchangeRecord, isPrivateRecord } from '@/core/records';
import { encodeSecret } from '@/core/secret';
import { engineSelfTest } from '@/core/selfTest';
import { checkSellForm, createSell, expectedRedeemFee, isContractConfirmed, temporaryAddress, timeNow, withContract, withPayout } from '@/core/sell';
import type { ChainView } from '@/core/states';
import * as vector from '@/core/testVector';
import type { PrivateRecord, SellRecord, ValidateTransaction } from '@/core/types';
import { Exchanges } from '@/services/exchanges';
import type { KaspaNode } from '@/services/kaspaRpc';
import { Meetings } from '@/services/meetings';
import { Monitor } from '@/services/monitor';
import { Redeems } from '@/services/spends';
import { StorageService } from '@/services/storage';
import { Vault } from '@/services/vault';
import { buyRecord, initSdk, loadEngine, MemoryDatabase, NOW, sellRecord } from '../helpers';

initSdk(); // not in beforeAll(): the test tables below already use the SDK

const HOUR = 3_600_000;
const SECRET = '42'.repeat(32);
const EXPIRY = Number(vector.terms.expiryMs);
const OTHER_WALLET = temporaryAddress(buyRecord()); // the address of key 1

const engine = loadEngine();

describe('engine self-test (section 8.3)', () => {
  it('passes only if correct spends are accepted and a wrong secret is rejected', () => {
    expect(() => engineSelfTest(engine)).not.toThrow();
    expect(() => engineSelfTest((text) => ({ ...engine(text), valid: true, error: null }))).toThrow('accepts a wrong secret');
    expect(() => engineSelfTest((text) => ({ ...engine(text), valid: false }))).toThrow();
    expect(() => engineSelfTest((text) => ({ ...engine(text), transactionId: '00'.repeat(32) }))).toThrow();
  });
});

describe('creating a sale', () => {
  it('makes a consistent record with a new key every time', () => {
    const [a, b] = [0, 1].map(() => createSell({ amount: '2.5', description: ' Lamp ' }, 'testnet-10', NOW));
    expect(isExchangeRecord(a.record) && isPrivateRecord(a.secrets) && isConsistent(a.record, a.secrets)).toBe(true);
    expect(a.record).toMatchObject({ state: 'DRAFT', description: 'Lamp', agreedAmountSompi: '250000000', terms: null });
    expect(a.secrets.privateKey).not.toBe(b.secrets.privateKey);
    expect(recipientKeyFromAddress(temporaryAddress(a.record), 'testnet-10')).toBe(a.record.temporaryPubKey);
  });
  it('checks the form', () => {
    expect(checkSellForm({ amount: '0.5', description: 'x'.repeat(81) })).toEqual(['AMOUNT', 'DESCRIPTION']);
  });
});

describe('importing a contract (section 8.2)', () => {
  const sale = () => {
    const { record } = createSell({ amount: '2.5', description: '' }, 'testnet-10', NOW);
    return { ...record, state: 'AWAITING_CONTRACT', backupConfirmed: true } as SellRecord;
  };
  const payloadFor = (seller: SellRecord, amount = '2.5') => {
    const form = { sellerAddress: temporaryAddress(seller), amount, expiryDays: '5', description: 'Old lamp' };
    const { record } = createBuy(form, 'testnet-10', NOW);
    const contractUtxo = { transactionId: 'ab'.repeat(32), index: 1, amountSompi: record.agreedAmountSompi, blockDaaScore: '5' };
    return contractPayload({ ...record, state: 'FUNDED', contractUtxo });
  };

  it("takes over the buyer's contract and asks for a new backup", () => {
    const seller = sale();
    const payload = payloadFor(seller);
    const imported = withContract(seller, payload, false, NOW);
    expect(imported).toMatchObject({ state: 'IMPORTED', description: 'Old lamp', backupConfirmed: false, lastCheck: null });
    expect(isExchangeRecord(imported)).toBe(true);
    expect(isContractConfirmed(imported)).toBe(false);
    expect(withContract({ ...seller, description: 'Mine' }, payload, false, NOW).description).toBe('Mine');
    expect(expectedRedeemFee(imported)).toBe(368_800n);
  });

  it('accepts a lower amount only with permission, and nothing else', () => {
    const seller = sale();
    const low = payloadFor(seller, '2.4');
    expect(() => withContract(seller, low, false, NOW)).toThrow('AMOUNT_TOO_LOW');
    expect(withContract(seller, low, true, NOW).contractUtxo?.amountSompi).toBe('240000000');
    expect(() => withContract(sale(), low, true, NOW)).toThrow('WRONG_RECIPIENT');
    expect(() => withContract(seller, { ...low, contractAddress: vector.CONTRACT_ADDRESS }, true, NOW)).toThrow('ADDRESS_MISMATCH');
    expect(() => withContract(seller, low, true, NOW + 6 * 24 * HOUR)).toThrow('EXPIRED');
  });

  it('never replaces a contract', () => {
    const seller = sale();
    const imported = withContract(seller, payloadFor(seller), false, NOW);
    expect(() => withContract(imported, payloadFor(seller), false, NOW)).toThrow('not allowed');
  });
});

describe('payout address (section 8.3)', () => {
  const imported = () => sellRecord({ state: 'IMPORTED', destination: null });
  it('keeps only the address and is ready at once if the contract was confirmed', () => {
    expect(withPayout(imported(), `${OTHER_WALLET}?amount=1`)).toMatchObject({ state: 'READY', destination: OTHER_WALLET });
  });
  it.each<[string, Partial<SellRecord>]>([
    ['without an online check', { lastCheck: null }],
    ['with 5,999 confirmations', { lastCheck: { ...sellRecord().lastCheck!, virtualDaaScore: '6999' } }],
    ['with a wrong clock', { lastCheck: { ...sellRecord().lastCheck!, deviceTimeMs: NOW + 11 * 60_000 } }],
  ])('is not ready %s', (_name, change) => {
    expect(withPayout({ ...imported(), ...change }, OTHER_WALLET).state).toBe('IMPORTED');
    expect(withPayout({ ...imported(), ...change, state: 'READY' }, OTHER_WALLET).state).toBe('IMPORTED');
  });
  it('refuses the contract address, the temporary address and late changes', () => {
    for (const address of [vector.CONTRACT_ADDRESS, temporaryAddress(sellRecord()), 'kaspa:x', '']) {
      expect(() => withPayout(imported(), address)).toThrow('Invalid payout address');
    }
    expect(() => withPayout(sellRecord({ state: 'SECRET_VERIFIED' }), OTHER_WALLET)).toThrow('cannot change');
  });
});

const { id } = sellRecord();
const noSecret: PrivateRecord = { schemaVersion: 1, privateKey: vector.key(2), secret: null, secretPhrase: null, signedTx: null };
let database: MemoryDatabase;
let storage: StorageService;
let exchanges: Exchanges;
beforeAll(async () => {
  database = new MemoryDatabase();
  storage = new StorageService(database);
  const vault = new Vault(storage);
  await vault.create('correct horse');
  exchanges = new Exchanges(storage, vault, ['testnet-10']);
});
const setup = (change: Partial<SellRecord> = {}, secrets: Partial<PrivateRecord> = {}) => {
  database.mode = 'ok';
  return exchanges.save(id, sellRecord(change), { ...noSecret, ...secrets });
};
const record = () => exchanges.get(id) as SellRecord;

describe('checking the secret at the meeting (section 8.4)', () => {
  const meet = (input: string | null = SECRET, now = NOW, validate = engine) => new Meetings(exchanges, validate, () => now).verify(id, input);

  it('stores the secret and the transaction before it says green', async () => {
    await setup();
    expect(await meet(encodeSecret(SECRET))).toEqual({ color: 'green' });
    expect(record()).toMatchObject({ state: 'SECRET_VERIFIED', submittedTxId: null, backupConfirmed: false });
    const stored = await exchanges.getPrivate(id);
    expect(stored.secret).toBe(SECRET);
    expect(JSON.parse(stored.signedTx!)).toMatchObject({ id: vector.REDEEM_TX_ID });
    // After a restart, from what is stored:
    expect(await meet(null)).toEqual({ color: 'green' });
    expect(await exchanges.getPrivate(id)).toEqual(stored);
  });

  it.each([
    [24 * HOUR, { color: 'green' }],
    [24 * HOUR - 1, { color: 'amber' }],
    [6 * HOUR, { color: 'amber' }],
    [6 * HOUR - 1, { color: 'red', reason: 'TOO_LATE', saved: true }],
    [-1, { color: 'red', reason: 'TOO_LATE', saved: true }],
  ])('with %d ms left', async (left, expected) => {
    await setup();
    expect(await meet(SECRET, EXPIRY - left)).toMatchObject(expected);
    expect(record().state).toBe('SECRET_VERIFIED'); // B can still try to collect
    expect(timeNow(record(), EXPIRY - left)?.color).toBe(expected.color);
  });

  it('is red when the clock went back', async () => {
    await setup();
    expect(await meet(SECRET, NOW - 1)).toMatchObject({ color: 'red', reason: 'CLOCK', saved: true });
  });

  it.each([
    ['43'.repeat(32), 'WRONG_SECRET'],
    [encodeSecret('43'.repeat(32)), 'OTHER_EXCHANGE'],
    ['hello', 'INVALID'],
    ['', 'INVALID'],
  ])('is red for %j and stores nothing', async (input, reason) => {
    await setup();
    expect(await meet(input)).toMatchObject({ color: 'red', reason, saved: false });
    expect(record().state).toBe('READY');
    expect(await exchanges.getPrivate(id)).toEqual(noSecret);
  });

  it.each<[string, ValidateTransaction, string]>([
    ['is missing', () => { throw new Error('not loaded'); }, 'ENGINE'],
    ['accepts everything', (text) => ({ ...engine(text), valid: true, error: null }), 'ENGINE'],
    ['rejects everything', (text) => ({ ...engine(text), valid: false }), 'ENGINE'],
  ])('is red when the engine %s, but keeps the secret', async (_name, validate, reason) => {
    await setup();
    expect(await meet(SECRET, NOW, validate)).toMatchObject({ color: 'red', reason, saved: true });
    expect(record().state).toBe('READY');
    expect(await exchanges.getPrivate(id)).toEqual({ ...noSecret, secret: SECRET });
    expect(await meet(null)).toEqual({ color: 'green' });
  });

  it('is red when the engine fails after the self-test', async () => {
    await setup();
    let calls = 0;
    const result = await meet(SECRET, NOW, (text) => {
      if (++calls > 3) throw new Error('crash');
      return engine(text);
    });
    expect(result).toMatchObject({ color: 'red', reason: 'VERIFICATION_FAILED', saved: true });
  });

  it.each(['fails', 'drops'] as const)('is red when a write %s', async (mode) => {
    await setup();
    database.mode = mode;
    expect(await meet()).toMatchObject({ color: 'red', reason: 'NOT_SAVED', saved: false });
    expect(record().state).toBe('READY');
    await setup({}, { secret: SECRET });
    database.mode = mode;
    expect(await meet()).toMatchObject({ color: 'red', reason: 'NOT_SAVED' });
    expect(record().state).toBe('READY');
  });

  it.each<[string, Partial<SellRecord>]>([
    ['not confirmed yet', { state: 'IMPORTED' }],
    ['restored and not checked again', { state: 'SECRET_VERIFIED', lastCheck: null }],
    ['lost', { state: 'LOST' }],
    ['without a payout address', { state: 'IMPORTED', destination: null }],
  ])('is red for a contract that is %s', async (_name, change) => {
    await setup(change);
    expect(await meet()).toMatchObject({ color: 'red', reason: 'NOT_READY', saved: true });
    expect(record().state).toBe(change.state);
    expect(timeNow(record(), NOW)).toBeNull();
  });

  it('is red when an online check loses the contract at the same moment', async () => {
    await setup();
    const running = meet();
    await exchanges.modify(id, (current) => ({ ...(current as SellRecord), state: 'IMPORTED', lastCheck: null }));
    expect(await running).toMatchObject({ color: 'red' });
  });

  it('is red for a purchase or an unknown exchange', async () => {
    await exchanges.save(id, buyRecord(), { ...noSecret, privateKey: vector.key(1), secret: SECRET });
    expect(await meet()).toMatchObject({ color: 'red', reason: 'NOT_READY' });
    expect(await new Meetings(exchanges, engine).verify('x', SECRET)).toMatchObject({ color: 'red' });
  });
});

describe('collecting the coins (section 8.6)', () => {
  const utxo = { transactionId: '11'.repeat(32), index: 0, amount: 10n ** 10n, blockDaaScore: 1000n, isCoinbase: false };
  let view: ChainView;
  let sent: string[];
  let answer: string | null;
  let redeems: Redeems;
  let monitor: Monitor;
  const id_ = (text: string) => (JSON.parse(text) as { id: string }).id;

  beforeEach(async () => {
    await setup();
    expect(await new Meetings(exchanges, engine, () => NOW).verify(id, SECRET)).toEqual({ color: 'green' });
    const check = { nodeUrl: 'ws://n', deviceTimeMs: NOW, pastMedianTimeMs: String(NOW - 135_000), virtualDaaScore: '9000' };
    view = { check, contractUtxos: [utxo], ownOutput: null, ownTxInMempool: false };
    sent = [];
    answer = null;
    const node: KaspaNode = {
      readView: () => Promise.resolve(view),
      feeRate: () => Promise.resolve(300),
      submit: (_network, text) => {
        expect(record().state).toBe('REDEEM_SUBMITTED'); // stored first
        sent.push(text);
        return answer ? Promise.reject(new Error(answer)) : Promise.resolve();
      },
    };
    redeems = new Redeems(exchanges, node, engine);
    monitor = new Monitor(exchanges, node);
  });

  it('sends the transaction from the meeting and follows it', async () => {
    expect(await redeems.stored(id)).toEqual({ destination: vector.DESTINATION, feeSompi: 368_800n, netSompi: 9_999_631_200n });
    expect(await redeems.sendStored(id)).toEqual({ result: 'SENT' });
    expect(id_(sent[0])).toBe(vector.REDEEM_TX_ID);
    expect(record().submittedTxId).toBe(vector.REDEEM_TX_ID);
    view = { ...view, contractUtxos: [], ownOutput: { ...utxo, blockDaaScore: 8950n } };
    await monitor.check(id);
    expect(record().state).toBe('REDEEM_SUBMITTED');
    view = { ...view, ownOutput: { ...utxo, blockDaaScore: 8900n } };
    await monitor.check(id);
    expect(record().state).toBe('REDEEMED');
  });

  it('still works after the expiry while the coins are there', async () => {
    view = { ...view, check: { ...view.check, pastMedianTimeMs: String(EXPIRY + 1) } };
    expect(await redeems.sendStored(id)).toEqual({ result: 'SENT' });
  });

  it('sends nothing when the coins are gone', async () => {
    view = { ...view, contractUtxos: [] };
    await expect(redeems.sendStored(id)).rejects.toMatchObject({ reason: 'GONE' });
    expect(sent).toEqual([]);
    expect(record()).toMatchObject({ state: 'SECRET_VERIFIED', submittedTxId: null });
  });

  it('pays another address with a new transaction and the fee of the node', async () => {
    const quote = await redeems.quote(id, OTHER_WALLET);
    expect(quote).toMatchObject({ destination: OTHER_WALLET, feeSompi: 553_200n, needsConfirmation: false });
    expect(await redeems.send(id, quote)).toEqual({ result: 'SENT' });
    expect(record()).toMatchObject({ destination: OTHER_WALLET, submittedTxId: id_(sent[0]) });
    expect(await redeems.stored(id)).toMatchObject({ destination: OTHER_WALLET, feeSompi: 553_200n });
  });

  it('goes back when the node refuses', async () => {
    answer = 'which is under the required amount of';
    expect(await redeems.sendStored(id)).toMatchObject({ result: 'FEE_TOO_LOW' });
    expect(record()).toMatchObject({ state: 'SECRET_VERIFIED', submittedTxId: null });
  });

  it('returns completely to an earlier transaction when a new one is refused', async () => {
    answer = 'timeout';
    expect(await redeems.sendStored(id)).toMatchObject({ result: 'UNKNOWN' });
    const [before, secrets] = [record(), await exchanges.getPrivate(id)];
    answer = 'already spent by transaction'; // the first one had arrived
    expect(await redeems.send(id, await redeems.quote(id, OTHER_WALLET))).toMatchObject({ result: 'CONFLICT' });
    expect(record()).toEqual({ ...before, state: 'SECRET_VERIFIED' });
    expect(await exchanges.getPrivate(id)).toEqual(secrets);
    answer = null;
    expect(await redeems.sendStored(id)).toEqual({ result: 'SENT' });
    expect(id_(sent[2])).toBe(vector.REDEEM_TX_ID);
  });
});
