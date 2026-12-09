import { beforeAll, describe, expect, it } from 'vitest';
import { checkSecretOffline, checkTime, isClockCorrect } from '@/core/meeting';
import { createSecret } from '@/core/secret';
import * as vector from '@/core/testVector';
import type { EngineReport, SellRecord } from '@/core/types';
import { initSdk, NOW, sellRecord } from '../helpers';

beforeAll(initSdk);

const HOUR = 3_600_000;
const EXPIRY = Number(vector.terms.expiryMs);
const SECRET = '42'.repeat(32);
const check = sellRecord().lastCheck!;

describe('time limits (section 8.4)', () => {
  it.each([
    ['more than 24 hours', 24 * HOUR + 1, 'green'],
    ['exactly 24 hours', 24 * HOUR, 'green'],
    ['just below 24 hours', 24 * HOUR - 1, 'amber'],
    ['exactly 6 hours', 6 * HOUR, 'amber'],
    ['just below 6 hours', 6 * HOUR - 1, 'red'],
    ['expired', -1, 'red'],
  ])('%s left', (_name, left, color) => {
    expect(checkTime(String(EXPIRY), check, EXPIRY - left)).toMatchObject({ color, timeLeftMs: left });
  });

  it('is red when the clock went back, was wrong at the last check, or is unusable', () => {
    const color = (now: number, last = check) => checkTime(String(EXPIRY), last, now).color;
    expect(color(check.deviceTimeMs)).toBe('green');
    expect(color(check.deviceTimeMs - 1)).toBe('red');
    expect(color(NOW + 1, { ...check, pastMedianTimeMs: String(NOW - 135_000 - 600_001) })).toBe('red');
    expect(color(NaN)).toBe('red');
    expect(checkTime('x', check, NOW).color).toBe('red');
  });

  it('allows a difference of exactly 10 minutes', () => {
    const at = (difference: number) => isClockCorrect({ deviceTimeMs: NOW + difference, pastMedianTimeMs: String(NOW - 135_000) });
    expect([-600_001, -600_000, 0, 600_000, 600_001].map(at)).toEqual([false, true, true, true, false]);
  });
});

// Prepared reports, to test how this app reads them. The real engine is tested in engine.test.ts.
describe('reading the engine report', () => {
  const good: EngineReport = { valid: true, transactionId: vector.REDEEM_TX_ID, feeSompi: 368_800n, error: null };
  const run = (report: () => EngineReport, record: SellRecord = sellRecord(), input = SECRET) =>
    checkSecretOffline(record, vector.key(2), input, 368_800n, report, () => NOW);

  it('accepts only a complete and matching report', () => {
    expect(run(() => good)).toMatchObject({ ok: true, secret: SECRET, spend: { transactionId: vector.REDEEM_TX_ID }, time: { color: 'green' } });
  });

  it.each<[string, unknown]>([
    ['not valid', { ...good, valid: false }],
    ['truthy but not true', { ...good, valid: 1 }],
    ['valid with an error', { ...good, error: { code: 'EvalFalse', message: '', inputIndex: 0 } }],
    ['another transaction', { ...good, transactionId: vector.REFUND_TX_ID }],
    ['no transaction ID', { ...good, transactionId: null }],
    ['another fee', { ...good, feeSompi: 368_801n }],
    ['a fee as text', { ...good, feeSompi: '368800' }],
    ['no fee', { ...good, feeSompi: null }],
    ['empty', {}],
    ['undefined', undefined],
  ])('refuses a report that is %s', (_name, report) => {
    expect(run(() => report as EngineReport)).toMatchObject({ ok: false, reason: 'VERIFICATION_FAILED' });
  });

  it('treats an exception as a failure and does not repeat its text', () => {
    const result = run(() => {
      throw new Error(SECRET);
    });
    expect(result).toEqual({ ok: false, reason: 'VERIFICATION_FAILED', detail: undefined });
  });

  it('never asks the engine about a wrong secret or an unconfirmed contract', () => {
    const forbidden = () => {
      throw new Error('called');
    };
    expect(run(forbidden, sellRecord(), createSecret().secret)).toEqual({ ok: false, reason: 'WRONG_SECRET' });
    const unready: Partial<SellRecord>[] = [
      { state: 'DRAFT' },
      { state: 'AWAITING_CONTRACT' },
      { state: 'IMPORTED' },
      { state: 'LOST' },
      { state: 'REDEEMED' },
      { lastCheck: null },
      { destination: null },
      { terms: null },
      { contractUtxo: null },
      { lastCheck: { ...check, virtualDaaScore: '6999' } }, // 5,999 confirmations
    ];
    for (const change of unready) expect(run(forbidden, sellRecord(change))).toEqual({ ok: false, reason: 'NOT_READY' });
  });

  it('keeps a correct secret apart from a time problem', () => {
    const late = checkSecretOffline(sellRecord(), vector.key(2), SECRET, 368_800n, () => good, () => EXPIRY - HOUR);
    expect(late).toMatchObject({ ok: true, time: { color: 'red', reason: 'TOO_LATE' } });
  });
});
