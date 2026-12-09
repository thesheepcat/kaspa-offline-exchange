import { beforeAll, describe, expect, it } from 'vitest';
import { classifyNodeError, countsAsSubmitted } from '@/core/nodeErrors';
import { selectFunding, type ChainUtxo } from '@/core/funding';
import { checkSecretOffline } from '@/core/meeting';
import { afterBuyAction, afterSellAction, updateBuy, updateSell, type BuyAction, type ChainView, type SellAction } from '@/core/states';
import * as vector from '@/core/testVector';
import type { BuyRecord, BuyState, SellRecord, SellState } from '@/core/types';
import { buyRecord, initSdk, NOW, sellRecord } from '../helpers';

beforeAll(initSdk);

const EXPIRY = Number(vector.terms.expiryMs);
const TX = 'aa'.repeat(32);
const utxo = (changes: Partial<ChainUtxo> = {}): ChainUtxo => ({
  transactionId: '11'.repeat(32),
  index: 0,
  amount: 10_000_000_000n,
  blockDaaScore: 1000n,
  isCoinbase: false,
  ...changes,
});
interface Options {
  utxos?: ChainUtxo[];
  pmt?: number;
  daa?: number;
  deviceTimeMs?: number;
  ownOutput?: ChainUtxo;
  ownTxInMempool?: boolean;
}
const view = (o: Options = {}): ChainView => {
  const pmt = o.pmt ?? NOW - 135_000;
  return {
    check: { nodeUrl: 'ws://n', deviceTimeMs: o.deviceTimeMs ?? pmt + 135_000, pastMedianTimeMs: String(pmt), virtualDaaScore: String(o.daa ?? 7000) },
    contractUtxos: o.utxos ?? [utxo()],
    ownOutput: o.ownOutput ?? null,
    ownTxInMempool: o.ownTxInMempool ?? false,
  };
};
const EXPIRED = EXPIRY + 1;
const own = (daa: number) => utxo({ transactionId: TX, amount: 9_999_631_200n, blockDaaScore: BigInt(daa) });

describe("A's steps", () => {
  const allowed: [BuyAction, Partial<Record<BuyState, BuyState>>][] = [
    ['confirmBackup', { DRAFT: 'AWAITING_FUNDS' }],
    ['cancel', { AWAITING_FUNDS: 'CANCELLED' }],
    ['revealSecret', { FUNDED: 'SECRET_REVEALED', SECRET_REVEALED: 'SECRET_REVEALED' }],
    ['submitRefund', { REFUND_AVAILABLE: 'REFUND_SUBMITTED', REFUND_SUBMITTED: 'REFUND_SUBMITTED' }],
    ['confirmRefunded', { REFUND_AVAILABLE: 'REFUNDED', REFUND_SUBMITTED: 'REFUNDED' }],
    ['confirmRedeemed', { REFUND_AVAILABLE: 'REDEEMED', REFUND_SUBMITTED: 'REDEEMED' }],
  ];
  const all: BuyState[] = ['DRAFT', 'AWAITING_FUNDS', 'FUNDED', 'SECRET_REVEALED', 'REFUND_AVAILABLE', 'REFUND_SUBMITTED', 'REDEEMED', 'REFUNDED', 'CANCELLED'];
  it.each(allowed)('%s', (action, table) => {
    for (const state of all) {
      if (table[state]) expect(afterBuyAction(state, action)).toBe(table[state]);
      else expect(() => afterBuyAction(state, action)).toThrow();
    }
  });
});

describe("B's steps", () => {
  const allowed: [SellAction, Partial<Record<SellState, SellState>>][] = [
    ['confirmBackup', { DRAFT: 'AWAITING_CONTRACT' }],
    ['importContract', { AWAITING_CONTRACT: 'IMPORTED' }],
    ['verifySecret', { READY: 'SECRET_VERIFIED', SECRET_VERIFIED: 'SECRET_VERIFIED' }],
    ['submitRedeem', { SECRET_VERIFIED: 'REDEEM_SUBMITTED', REDEEM_SUBMITTED: 'REDEEM_SUBMITTED' }],
    ['confirmRedeemed', { SECRET_VERIFIED: 'REDEEMED', REDEEM_SUBMITTED: 'REDEEMED' }],
    ['confirmLost', { SECRET_VERIFIED: 'LOST', REDEEM_SUBMITTED: 'LOST' }],
  ];
  const all: SellState[] = ['DRAFT', 'AWAITING_CONTRACT', 'IMPORTED', 'READY', 'SECRET_VERIFIED', 'REDEEM_SUBMITTED', 'REDEEMED', 'LOST'];
  it.each(allowed)('%s', (action, table) => {
    for (const state of all) {
      if (table[state]) expect(afterSellAction(state, action)).toBe(table[state]);
      else expect(() => afterSellAction(state, action)).toThrow();
    }
  });
});

describe("A's online check", () => {
  const unfunded: Partial<BuyRecord> = { state: 'AWAITING_FUNDS', contractUtxo: null };
  const accepted = { transactionId: '11'.repeat(32), index: 0, amountSompi: '9000000000', blockDaaScore: '1000' };
  const sent: Partial<BuyRecord> = { state: 'REFUND_SUBMITTED', submittedTxId: TX };
  it.each<[string, Partial<BuyRecord>, Options, BuyState, string | null]>([
    ['nothing arrived', unfunded, { utxos: [] }, 'AWAITING_FUNDS', null],
    ['nothing arrived before expiry', unfunded, { utxos: [], pmt: EXPIRED }, 'CANCELLED', null],
    ['99 confirmations', unfunded, { daa: 1099 }, 'AWAITING_FUNDS', 'CONFIRMING'],
    ['100 confirmations', unfunded, { daa: 1100 }, 'FUNDED', null],
    ['wrong amount', unfunded, { utxos: [utxo({ amount: 9_000_000_000n })] }, 'AWAITING_FUNDS', 'AMOUNT_DIFFERS'],
    ['wrong amount, accepted by A', { ...unfunded, contractUtxo: accepted }, { utxos: [utxo({ amount: 9_000_000_000n })] }, 'FUNDED', null],
    ['wrong amount, expired', unfunded, { utxos: [utxo({ amount: 9_000_000_000n })], pmt: EXPIRED }, 'REFUND_AVAILABLE', null],
    ['late payment to a cancelled exchange', { state: 'CANCELLED', contractUtxo: null }, {}, 'FUNDED', null],
    ['late payment after expiry', { state: 'CANCELLED', contractUtxo: null }, { pmt: EXPIRED }, 'REFUND_AVAILABLE', null],
    ['cancelled, still empty', { state: 'CANCELLED', contractUtxo: null }, { utxos: [] }, 'CANCELLED', null],
    ['funded, unspent', {}, {}, 'FUNDED', null],
    ['network time equal to the expiry', {}, { pmt: EXPIRY }, 'FUNDED', null],
    ['network time later than the expiry', {}, { pmt: EXPIRED }, 'REFUND_AVAILABLE', null],
    ['revealed, unspent', { state: 'SECRET_REVEALED' }, {}, 'SECRET_REVEALED', null],
    ['revealed, expired', { state: 'SECRET_REVEALED' }, { pmt: EXPIRED }, 'REFUND_AVAILABLE', null],
    ['funded, redeemed', {}, { utxos: [] }, 'REDEEMED', null],
    ['revealed, redeemed', { state: 'SECRET_REVEALED' }, { utxos: [] }, 'REDEEMED', null],
    ['redeemed after expiry, no refund sent', { state: 'REFUND_AVAILABLE' }, { utxos: [], pmt: EXPIRED }, 'REDEEMED', null],
    ['refund waiting', sent, { pmt: EXPIRED, ownTxInMempool: true }, 'REFUND_SUBMITTED', null],
    ['refund dropped', sent, { pmt: EXPIRED }, 'REFUND_AVAILABLE', null],
    ['refund accepted, 99 confirmations', sent, { utxos: [], pmt: EXPIRED, ownOutput: own(6901) }, 'REFUND_SUBMITTED', 'CONFIRMING'],
    ['refund accepted, 100 confirmations', sent, { utxos: [], pmt: EXPIRED, ownOutput: own(6900) }, 'REFUNDED', null],
    ['refund sent, spent by someone', sent, { utxos: [], pmt: EXPIRED }, 'REFUND_SUBMITTED', 'SPENT_UNCLEAR'],
    ['finished', { state: 'REFUNDED', submittedTxId: TX }, { utxos: [], pmt: EXPIRED }, 'REFUNDED', null],
  ])('%s', (_name, record, options, state, notice) => {
    const result = updateBuy(buyRecord(record), view(options));
    expect([result.record.state, result.notice]).toEqual([state, notice]);
  });

  it('never changes the input', () => {
    const record = Object.freeze(buyRecord());
    updateBuy(record, view({ pmt: EXPIRED }));
    expect(record.state).toBe('FUNDED');
  });
});

describe("B's online check", () => {
  const imported: Partial<SellRecord> = { state: 'IMPORTED' };
  const verified: Partial<SellRecord> = { state: 'SECRET_VERIFIED' };
  const sent: Partial<SellRecord> = { state: 'REDEEM_SUBMITTED', submittedTxId: TX };
  it.each<[string, Partial<SellRecord>, Options, SellState, string | null]>([
    ['5,999 confirmations', imported, { daa: 6999 }, 'IMPORTED', 'CONFIRMING'],
    ['6,000 confirmations', imported, { daa: 7000 }, 'READY', null],
    ['no payout address', { ...imported, destination: null }, {}, 'IMPORTED', null],
    ['wrong clock', imported, { deviceTimeMs: NOW + 600_001 }, 'IMPORTED', 'CLOCK_WRONG'],
    ['clock wrong later', {}, { deviceTimeMs: NOW + 600_001 }, 'IMPORTED', 'CLOCK_WRONG'],
    ['another amount', imported, { utxos: [utxo({ amount: 9_999_999_999n })] }, 'IMPORTED', 'MISMATCH'],
    ['a higher amount', {}, { utxos: [utxo({ amount: 10_000_000_001n })] }, 'IMPORTED', 'MISMATCH'],
    ['coinbase', {}, { utxos: [utxo({ isCoinbase: true })] }, 'IMPORTED', 'MISMATCH'],
    ['another outpoint', {}, { utxos: [utxo({ index: 1 })] }, 'IMPORTED', 'NOT_FOUND'],
    ['not found', imported, { utxos: [] }, 'IMPORTED', 'NOT_FOUND'],
    ['not found after being ready', {}, { utxos: [] }, 'IMPORTED', 'NOT_FOUND'],
    ['still there after expiry', verified, { pmt: EXPIRED }, 'SECRET_VERIFIED', null],
    ['refunded by A', {}, { utxos: [], pmt: EXPIRED }, 'LOST', null],
    ['imported, refunded by A', imported, { utxos: [], pmt: EXPIRED }, 'LOST', null],
    ['verified, refunded by A', verified, { utxos: [], pmt: EXPIRED }, 'LOST', null],
    ['verified, not found before expiry', verified, { utxos: [] }, 'SECRET_VERIFIED', 'NOT_FOUND'],
    ['redeem waiting', sent, { ownTxInMempool: true }, 'REDEEM_SUBMITTED', null],
    ['redeem dropped', sent, {}, 'SECRET_VERIFIED', null],
    ['redeem accepted, 99 confirmations', sent, { utxos: [], ownOutput: own(6901) }, 'REDEEM_SUBMITTED', 'CONFIRMING'],
    ['redeem accepted, 100 confirmations', sent, { utxos: [], ownOutput: own(6900) }, 'REDEEMED', null],
    ['payout already spent, before expiry', sent, { utxos: [] }, 'REDEEMED', null],
    ['redeem sent, spent after expiry', sent, { utxos: [], pmt: EXPIRED }, 'REDEEM_SUBMITTED', 'SPENT_UNCLEAR'],
    ['lost stays lost', { state: 'LOST' }, { utxos: [], pmt: EXPIRED }, 'LOST', null],
    ['finished', { state: 'REDEEMED' }, { utxos: [] }, 'REDEEMED', null],
  ])('%s', (_name, record, options, state, notice) => {
    const result = updateSell(sellRecord(record), view(options), false);
    expect([result.record.state, result.notice]).toEqual([state, notice]);
  });

  it('lets B redeem after a wrong LOST, if the coins are still there', () => {
    expect(updateSell(sellRecord({ state: 'LOST' }), view(), true).record.state).toBe('SECRET_VERIFIED');
  });

  it.each<[string, Options]>([
    ['is gone', { utxos: [] }],
    ['has another amount', { utxos: [utxo({ amount: 1n })] }],
  ])('keeps the offline result red when the contract %s, even for a verified secret', (_name, options) => {
    const { record } = updateSell(sellRecord(verified), view(options), true);
    const report = { valid: true, transactionId: vector.REDEEM_TX_ID, feeSompi: 368800n, error: null };
    const result = checkSecretOffline(record, vector.key(2), '42'.repeat(32), 368_800n, () => report, () => NOW + 1);
    expect(result).toEqual({ ok: false, reason: 'NOT_READY' });
  });
});

describe('choosing the payment (section 8.1)', () => {
  const [exact, late, low] = [utxo(), utxo({ transactionId: '22'.repeat(32), blockDaaScore: 2000n }), utxo({ transactionId: '33'.repeat(32), amount: 5n * 10n ** 8n })];
  it('uses the exact one and reports the others', () => {
    expect(selectFunding([late, low, exact], 10n ** 10n)).toEqual({ exact, acceptable: [], others: [low, late] });
  });
  it('offers the others only without an exact match', () => {
    const dust = utxo({ transactionId: '44'.repeat(32), amount: 1n });
    const mined = utxo({ transactionId: '55'.repeat(32), isCoinbase: true });
    expect(selectFunding([low, dust, mined], 10n ** 10n)).toEqual({ exact: null, acceptable: [low], others: [low, dust, mined] });
  });
});

describe('node errors (section 8.8)', () => {
  it.each([
    ['transaction x is already in the mempool', 'ALREADY_IN_MEMPOOL', true],
    ['transaction x was already accepted by the consensus', 'ALREADY_ACCEPTED', true],
    ['output x already spent by transaction y in the mempool', 'CONFLICT', false],
    ['transaction x is an orphan where orphan is disallowed', 'UTXO_UNKNOWN', false],
    ['transaction x is not finalized', 'NOT_FINALIZED', false],
    ['has 50000 fees which is under the required amount of 184400', 'FEE_TOO_LOW', false],
    ['failed to verify the signature script: x', 'SCRIPT_FAILED', false],
    ['timeout', 'UNKNOWN', false],
  ])('%s', (text, kind, submitted) => {
    expect(classifyNodeError(new Error(`RPC Server (remote error) -> ${text}`))).toBe(kind);
    expect(classifyNodeError(text)).toBe(kind);
    expect(countsAsSubmitted(classifyNodeError(text))).toBe(submitted);
  });
});
