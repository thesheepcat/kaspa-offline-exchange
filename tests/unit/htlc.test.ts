import { beforeAll, describe, expect, it } from 'vitest';
import * as htlc from '@/core/htlc';
import { sdkSelfTest } from '@/core/selfTest';
import * as vector from '@/core/testVector';
import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { initSdk } from '../helpers';

const { NETWORK, DESTINATION, REDEEM_SCRIPT, terms, redeem, refund, key } = vector;

beforeAll(initSdk);

describe('contract test vector (section 4.4)', () => {
  it('derives the keys and addresses', () => {
    expect(new kaspa.PrivateKey(key(1)).toPublicKey().toXOnlyPublicKey().toString()).toBe(terms.refundPubKey);
    expect(new kaspa.PrivateKey(key(2)).toPublicKey().toXOnlyPublicKey().toString()).toBe(terms.recipientPubKey);
    expect(new kaspa.PrivateKey(key(2)).toAddress(NETWORK).toString()).toBe(
      'kaspatest:qrrqglu5g8kh6mfsg4qxa9wq0nv9cauwfwxw70984wkqnw2uwz0w2s4hfa0l0',
    );
    expect(new kaspa.PrivateKey(key(3)).toAddress(NETWORK).toString()).toBe(DESTINATION);
  });

  it('builds the redeem script and the contract address', () => {
    expect(htlc.buildRedeemScript(terms)).toBe(REDEEM_SCRIPT);
    expect(htlc.contractAddress(REDEEM_SCRIPT, NETWORK)).toBe(
      vector.CONTRACT_ADDRESS,
    );
  });

  it('computes the minimum fees', () => {
    expect(htlc.minimumFee(redeem)).toBe(184_400n);
    expect(htlc.minimumFee(refund)).toBe(181_100n);
  });

  it('builds the expected transactions', () => {
    expect(htlc.buildSignedSpend({ ...redeem, feeSompi: 368_800n }).id).toBe(
      vector.REDEEM_TX_ID,
    );
    expect(htlc.buildSignedSpend({ ...refund, feeSompi: 362_200n }).id).toBe(
      vector.REFUND_TX_ID,
    );
  });

  it('passes the self-test that the app runs', () => {
    expect(() => sdkSelfTest()).not.toThrow();
  });

  it('rejects malformed and foreign addresses without aborting the WASM instance', () => {
    expect(htlc.parseAddress('not an address', NETWORK)).toBeNull();
    expect(htlc.parseAddress(DESTINATION, 'mainnet')).toBeNull();
    expect(htlc.parseAddress(` ${DESTINATION}\n`, NETWORK)?.toString()).toBe(DESTINATION);
  });
});
