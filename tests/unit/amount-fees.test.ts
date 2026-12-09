import { beforeAll, describe, expect, it } from 'vitest';
import { formatKas, isAmountAllowed, parseKas } from '@/core/amount';
import { chooseFee, estimateRedeemFee, feeNeedsConfirmation } from '@/core/fees';
import { buildSignedSpend } from '@/core/htlc';
import * as vector from '@/core/testVector';
import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { initSdk } from '../helpers';

beforeAll(initSdk);

describe('amounts', () => {
  it.each([
    ['0.1', 10_000_000n],
    ['1', 100_000_000n],
    [' 12.5 ', 1_250_000_000n],
    ['0.12345678', 12_345_678n],
    ['10000000', 1_000_000_000_000_000n],
    ['0.123456789', null],
    ['1,5', null],
    ['1,000.5', null],
    ['-1', null],
    ['', null],
    ['.5', null],
    ['5.', null],
    ['1e3', null],
    ['0x10', null],
    ['٣', null],
  ])('parses %j as %s', (text, expected) => expect(parseKas(text)).toBe(expected));

  it('formats amounts exactly, and back', () => {
    for (const sompi of [0n, 1n, 10_000_000n, 100_000_000n, 9_999_631_200n, 999_999_999_999_999n]) {
      expect(parseKas(formatKas(sompi))).toBe(sompi);
    }
    expect(formatKas(9_999_631_200n)).toBe('99.996312');
  });

  it('allows 1 to 10,000,000 KAS', () => {
    expect([99_999_999n, 100_000_000n, 10n ** 15n, 10n ** 15n + 1n].map(isAmountAllowed)).toEqual([false, true, true, false]);
  });
});

describe('fees (section 4.5)', () => {
  it.each([
    [null, 368_800n],
    [1, 368_800n],
    [100, 368_800n],
    [150, 368_800n],
    [200, 368_800n],
    [300, 553_200n],
    [300.001, 553_202n], // rounded up,
    [NaN, 368_800n],
  ])('a rate of %s gives %s', (rate, fee) => expect(chooseFee(184_400n, rate)).toBe(fee));

  it('asks for confirmation above 0.1 KAS', () => {
    expect(feeNeedsConfirmation(10_000_000n)).toBe(false);
    expect(feeNeedsConfirmation(10_000_001n)).toBe(true);
    expect(feeNeedsConfirmation(chooseFee(184_400n, Infinity))).toBe(true);
  });

  it('estimates the redeem fee without the secret', () => {
    expect(estimateRedeemFee(vector.redeem, null)).toBe(368_800n);
  });

  it.each([1n, 2n, 100n, 10_000_000n])('covers the final transaction for %s KAS', (kas) => {
    const request = { ...vector.redeem, utxo: { ...vector.redeem.utxo, amount: kas * 100_000_000n } };
    const feeSompi = estimateRedeemFee(request, null);
    const required = kaspa.calculateTransactionFee(vector.NETWORK, buildSignedSpend({ ...request, feeSompi }), 1);
    expect(required).toBeDefined();
    expect(feeSompi).toBeGreaterThanOrEqual(required!);
  });
});
