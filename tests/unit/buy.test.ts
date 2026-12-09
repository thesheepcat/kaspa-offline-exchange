import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { recipientKeyFromAddress } from '@/core/addresses';
import { checkBuyForm, contractPayload, createBuy, exchangeAddress, expectedFee, fundingProblem } from '@/core/buy';
import { encodeContract, parseContract } from '@/core/contractText';
import type { ChainUtxo } from '@/core/funding';
import { isConsistent, isExchangeRecord, isPrivateRecord } from '@/core/records';
import { temporaryAddress } from '@/core/sell';
import { readSettings } from '@/core/settings';
import type { ChainView } from '@/core/states';
import * as vector from '@/core/testVector';
import type { BuyRecord, PrivateRecord, ValidateTransaction } from '@/core/types';
import { NodeUnusableError } from '@/services/chain';
import { Exchanges } from '@/services/exchanges';
import type { KaspaNode } from '@/services/kaspaRpc';
import { Monitor } from '@/services/monitor';
import { Refunds } from '@/services/spends';
import { StorageService } from '@/services/storage';
import { Vault } from '@/services/vault';
import { buyRecord, initSdk, loadEngine, MemoryDatabase, NOW } from '../helpers';

initSdk(); // not in beforeAll(): the test tables below already use the SDK

const DAY = 86_400_000;
const SELLER = 'kaspatest:qrrqglu5g8kh6mfsg4qxa9wq0nv9cauwfwxw70984wkqnw2uwz0w2s4hfa0l0';
const form = { sellerAddress: SELLER, amount: '100', expiryDays: '5', description: ' Bicycle ' };

describe('creating a purchase', () => {
  it('makes a consistent record with new keys every time', () => {
    const [a, b] = [createBuy(form, 'testnet-10', NOW), createBuy(form, 'testnet-10', NOW)];
    expect(isExchangeRecord(a.record) && isPrivateRecord(a.secrets) && isConsistent(a.record, a.secrets)).toBe(true);
    expect(a.record).toMatchObject({ state: 'DRAFT', description: 'Bicycle', agreedAmountSompi: '10000000000', backupConfirmed: false });
    expect(a.record.terms).toMatchObject({ recipientPubKey: vector.terms.recipientPubKey, expiryMs: String(NOW + 5 * DAY) });
    expect(new Set([a, b].flatMap(({ secrets }) => [secrets.privateKey, secrets.secret])).size).toBe(4);
    expect(exchangeAddress(a.record)).not.toBe(exchangeAddress(b.record));
    expect(JSON.stringify(a.record)).not.toContain(a.secrets.secret);
  });

  it.each([
    ['address', { sellerAddress: 'x' }, 'ADDRESS'],
    ['contract address', { sellerAddress: vector.CONTRACT_ADDRESS }, 'ADDRESS'],
    ['amount', { amount: '0.99999999' }, 'AMOUNT'],
    ['amount with comma', { amount: '1,5' }, 'AMOUNT'],
    ['no days', { expiryDays: '0' }, 'EXPIRY'],
    ['31 days', { expiryDays: '31' }, 'EXPIRY'],
    ['half a day', { expiryDays: '1.5' }, 'EXPIRY'],
    ['description', { description: 'x'.repeat(81) }, 'DESCRIPTION'],
  ])('refuses a bad %s', (_name, change, problem) => {
    expect(checkBuyForm({ ...form, ...change }, 'testnet-10', [])).toEqual([problem]);
    expect(() => createBuy({ ...form, ...change }, 'testnet-10', NOW)).toThrow();
  });

  it("uses the seller's address for one paid exchange only", () => {
    expect(checkBuyForm(form, 'testnet-10', [buyRecord()])).toEqual(['ADDRESS_USED']);
    expect(checkBuyForm(form, 'testnet-10', [buyRecord({ state: 'CANCELLED' }), buyRecord({ state: 'DRAFT' })])).toEqual([]);
  });

  it('gives B a text that matches the contract, only once it is funded', () => {
    const parsed = parseContract(encodeContract(contractPayload(buyRecord())));
    expect(parsed).toMatchObject({ ok: true, value: { contractAddress: vector.CONTRACT_ADDRESS, amountSompi: '10000000000' } });
    for (const state of ['DRAFT', 'AWAITING_FUNDS', 'REFUND_AVAILABLE', 'REDEEMED'] as const) {
      expect(() => contractPayload(buyRecord({ state }))).toThrow();
    }
  });

  it('shows the fees of section 4.4 in advance', () => {
    expect(expectedFee(buyRecord(), 10n ** 10n, 'redeem')).toBe(368_800n);
    expect(expectedFee(buyRecord(), 10n ** 10n, 'refund')).toBe(362_200n);
  });

  it('stops the payment when the clock or the expiry is wrong', () => {
    const at = (networkTime: number, deviceTimeMs = networkTime) =>
      fundingProblem(buyRecord({ lastCheck: { ...buyRecord().lastCheck!, deviceTimeMs, pastMedianTimeMs: String(networkTime - 135_000) } }));
    const expiry = Number(vector.terms.expiryMs);
    expect(at(NOW)).toBeNull();
    expect(at(NOW, NOW + 601_000)).toBe('CLOCK');
    expect(at(expiry - 31 * DAY)).toBeNull();
    expect(at(expiry - 31 * DAY - 1)).toBe('EXPIRY'); // created with a clock that was far ahead
    expect(at(expiry - DAY / 4)).toBeNull();
    expect(at(expiry - DAY / 4 + 1)).toBe('EXPIRY');
    expect(fundingProblem(buyRecord({ lastCheck: null }))).toBeNull();
  });
});

const EXPIRED = Number(vector.terms.expiryMs) + 1;
const contractUtxo: ChainUtxo = { transactionId: '11'.repeat(32), index: 0, amount: 10n ** 10n, blockDaaScore: 1000n, isCoinbase: false };
const extra: ChainUtxo = { ...contractUtxo, transactionId: '22'.repeat(32), amount: 5n * 10n ** 8n };

class FakeNode implements KaspaNode {
  utxos = [contractUtxo, extra];
  networkTime = EXPIRED;
  inMempool = false;
  rate = 100;
  submitted: string[] = [];
  onView: () => void | Promise<void> = () => undefined;
  onSubmit: () => void | Promise<void> = () => undefined;
  readView = async (): Promise<ChainView> => {
    await this.onView();
    const check = { nodeUrl: 'ws://n', deviceTimeMs: this.networkTime, pastMedianTimeMs: String(this.networkTime), virtualDaaScore: '9000' };
    return { check, contractUtxos: this.utxos, ownOutput: null, ownTxInMempool: this.inMempool };
  };
  feeRate = () => Promise.resolve(this.rate);
  submit = async (_network: string, signedTx: string) => {
    this.submitted.push(signedTx);
    await this.onSubmit();
  };
}

const engine = loadEngine();
const reject = (text: string) => () => {
  throw new Error(`RPC Server (remote error) -> ${text}`);
};

const OWN_ADDRESS = temporaryAddress(buyRecord());

describe('refund (section 8.7)', () => {
  const secrets: PrivateRecord = { schemaVersion: 1, privateKey: vector.key(1), secret: '42'.repeat(32), secretPhrase: 'x', signedTx: null };
  let storage: StorageService;
  let vault: Vault;
  beforeAll(async () => {
    storage = new StorageService(new MemoryDatabase());
    vault = new Vault(storage);
    await vault.create('correct horse');
  });

  let node: FakeNode;
  let exchanges: Exchanges;
  let refunds: Refunds;
  let monitor: Monitor;
  const { id } = buyRecord();
  const record = () => exchanges.get(id) as BuyRecord;
  const setup = async (change: Partial<BuyRecord> = {}, validate = engine) => {
    node = new FakeNode();
    exchanges = new Exchanges(storage, vault, ['testnet-10']);
    refunds = new Refunds(exchanges, node, validate);
    monitor = new Monitor(exchanges, node);
    await exchanges.save(id, buyRecord({ state: 'REFUND_AVAILABLE', destination: null, ...change }), secrets);
  };
  beforeEach(() => setup());
  const send = async () => refunds.send(id, await refunds.quote(id, vector.DESTINATION));

  it('has a valid address to refuse', () => expect(recipientKeyFromAddress(OWN_ADDRESS, 'testnet-10')).toBe(buyRecord().temporaryPubKey));

  it('shows the fee first, then stores the transaction before sending it', async () => {
    const quote = await refunds.quote(id, `${vector.DESTINATION}?amount=3`);
    expect(quote).toMatchObject({ destination: vector.DESTINATION, feeSompi: 362_200n, netSompi: 9_999_637_800n, needsConfirmation: false });
    expect(node.submitted).toEqual([]);
    node.onSubmit = async () => {
      expect(record()).toMatchObject({ state: 'REFUND_SUBMITTED', submittedTxId: vector.REFUND_TX_ID, destination: vector.DESTINATION });
      expect((await exchanges.getPrivate(id)).signedTx).toBe(node.submitted[0]);
    };
    expect(await refunds.send(id, quote)).toEqual({ result: 'SENT' });
  });

  it('asks for confirmation of an unusual fee', async () => {
    node.rate = 10_000;
    expect(await refunds.quote(id, vector.DESTINATION)).toMatchObject({ feeSompi: 18_110_000n, needsConfirmation: true });
  });

  it("trusts the network's time only", async () => {
    node.networkTime = EXPIRED - 1;
    await expect(refunds.quote(id, vector.DESTINATION)).rejects.toMatchObject({ reason: 'TOO_EARLY' });
  });

  it.each([SELLER.slice(0, -1), vector.CONTRACT_ADDRESS, OWN_ADDRESS, ''])(
    'refuses %j as the refund address',
    async (address) => await expect(refunds.quote(id, address)).rejects.toMatchObject({ reason: 'ADDRESS' }),
  );

  it('sends nothing that the engine does not accept', async () => {
    for (const validate of [(text: string) => ({ ...engine(text), valid: false }), reject('engine')] as ValidateTransaction[]) {
      await setup({}, validate);
      await expect(send()).rejects.toThrow();
      expect(node.submitted).toEqual([]);
      expect(record()).toMatchObject({ state: 'REFUND_AVAILABLE', submittedTxId: null });
    }
  });

  it('sends nothing when the coins are gone', async () => {
    const quote = await refunds.quote(id, vector.DESTINATION);
    node.utxos = [extra];
    await expect(refunds.send(id, quote)).rejects.toMatchObject({ reason: 'GONE' });
    expect(node.submitted).toEqual([]);
  });

  it.each([
    ['is already in the mempool'],
    ['was already accepted by the consensus'],
  ])('counts "%s" as sent', async (text) => {
    node.onSubmit = reject(text);
    expect(await send()).toEqual({ result: 'SENT' });
    expect(record().state).toBe('REFUND_SUBMITTED');
  });

  it.each([
    ['is not finalized', 'NOT_FINALIZED'],
    ['which is under the required amount of', 'FEE_TOO_LOW'],
    ['failed to verify the signature script', 'SCRIPT_FAILED'],
    ['already spent by transaction', 'CONFLICT'],
    ['is an orphan where orphan is disallowed', 'UTXO_UNKNOWN'],
  ])('goes back when the node says "%s"', async (text, result) => {
    node.onSubmit = reject(text);
    expect(await send()).toMatchObject({ result });
    expect(record()).toMatchObject({ state: 'REFUND_AVAILABLE', submittedTxId: null });
  });

  it('recognises that B won after a conflict', async () => {
    node.onSubmit = reject('already spent by transaction');
    await send();
    node.utxos = [];
    await monitor.check(id);
    expect(record().state).toBe('REDEEMED');
  });

  it('keeps an unanswered transaction and sends the same one again', async () => {
    node.onSubmit = () => {
      throw new Error('timeout');
    };
    expect(await send()).toMatchObject({ result: 'UNKNOWN' });
    expect(record()).toMatchObject({ state: 'REFUND_SUBMITTED', submittedTxId: vector.REFUND_TX_ID });
    await monitor.check(id); // neither in the mempool nor accepted
    expect(record()).toMatchObject({ state: 'REFUND_AVAILABLE', submittedTxId: vector.REFUND_TX_ID });
    node.onSubmit = () => undefined;
    expect(await refunds.sendStored(id)).toEqual({ result: 'SENT' });
    expect(node.submitted[1]).toBe(node.submitted[0]);
    expect(record().state).toBe('REFUND_SUBMITTED');
  });

  it('refunds an extra payment without touching the contract', async () => {
    await setup({ state: 'REFUNDED', destination: vector.DESTINATION, submittedTxId: 'aa'.repeat(32) });
    const before = record();
    const quote = await refunds.quote(id, vector.DESTINATION, extra);
    expect(quote.utxo).toEqual(extra);
    expect(await refunds.sendExtra(id, quote)).toEqual({ result: 'SENT' });
    expect(record()).toEqual(before);
    await expect(refunds.sendExtra(id, { ...quote, utxo: contractUtxo })).rejects.toThrow('Not an extra payment');
    node.utxos = [{ ...extra, amount: 1_000_000n }];
    await expect(refunds.quote(id, vector.DESTINATION, extra)).rejects.toMatchObject({ reason: 'TOO_SMALL' });
  });

  it('refunds a payment that A never accepted', async () => {
    await setup({ contractUtxo: null });
    node.utxos = [{ ...extra, index: 1, amount: 1000n }, extra];
    expect(await send()).toEqual({ result: 'SENT' });
    expect(record().contractUtxo?.transactionId).toBe(extra.transactionId);
  });

  describe('online check', () => {
    it('changes nothing when it fails', async () => {
      const before = record();
      node.onView = () => {
        throw new NodeUnusableError('NOT_SYNCED');
      };
      await monitor.check(id);
      expect(monitor.snapshot().get(id)).toMatchObject({ failure: 'NOT_SYNCED' });
      node.onView = reject('x');
      await monitor.check(id);
      expect(monitor.snapshot().get(id)).toMatchObject({ failure: 'NO_CONNECTION' });
      expect(record()).toEqual(before);
    });

    it('never undoes a step that the user took meanwhile', async () => {
      await setup({ state: 'FUNDED' });
      node.networkTime = NOW;
      node.onView = () => exchanges.modify(id, (current) => ({ ...(current as BuyRecord), state: 'SECRET_REVEALED' }));
      await monitor.check(id);
      expect(record()).toMatchObject({ state: 'SECRET_REVEALED', lastCheck: { virtualDaaScore: '9000' } });
    });

    it('ignores an answer about an older transaction', async () => {
      await setup({ state: 'REFUND_SUBMITTED', submittedTxId: 'aa'.repeat(32) });
      node.onView = () => exchanges.modify(id, (current) => ({ ...current, submittedTxId: 'bb'.repeat(32) }));
      await monitor.check(id);
      expect(record().state).toBe('REFUND_SUBMITTED');
    });

    it('runs once for simultaneous requests and skips drafts', async () => {
      let calls = 0;
      node.onView = () => void calls++;
      await Promise.all([monitor.check(id), monitor.check(id)]);
      expect(calls).toBe(1);
      await setup({ state: 'DRAFT' });
      node.onView = () => void calls++;
      await monitor.checkAll();
      expect(calls).toBe(1);
    });
  });
});

describe('settings', () => {
  it('falls back to safe values', () => {
    const enabled = ['mainnet', 'testnet-10'] as const;
    const defaults = { schemaVersion: 1, network: 'mainnet', connection: 'auto', nodeAddress: {}, theme: 'light' };
    expect(readSettings(null, enabled)).toEqual(defaults);
    expect(readSettings({ network: 'simnet', connection: 1, nodeAddress: { simnet: 'x', 'testnet-10': 5 }, theme: 'x' }, enabled)).toEqual(defaults);
    expect(readSettings({ network: 'testnet-10' }, enabled).network).toBe('testnet-10');
    expect(readSettings({ connection: 'own', nodeAddress: { 'testnet-10': 'a' } }, enabled)).toMatchObject({ connection: 'own', nodeAddress: { 'testnet-10': 'a' } });
  });
});
