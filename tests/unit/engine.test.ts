import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { checkSecretOffline, isSpendOf } from '@/core/meeting';
import { createSecret, hashSecret } from '@/core/secret';
import { buildRedeemScript, buildSignedSpend, minimumFee } from '@/core/htlc';
import * as vector from '@/core/testVector';
import type { SellRecord, ValidateTransaction } from '@/core/types';
import { validateSignedTransaction, type Engine } from '@/core/validate';
import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { initSdk, loadEngine, NOW, sellRecord, unusualSpend } from '../helpers';

const MAX_SEQUENCE = 0xffff_ffff_ffff_ffffn;

describe('verification engine (section 14)', () => {
  let validate: ValidateTransaction;
  beforeAll(() => {
    initSdk();
    validate = loadEngine();
  });
  const redeem = () => buildSignedSpend({ ...vector.redeem, feeSompi: 368_800n });
  const refund = () => buildSignedSpend({ ...vector.refund, feeSompi: 362_200n });

  it('accepts the test vector', () => {
    expect(validate(redeem().serializeToSafeJSON())).toMatchObject({ valid: true, transactionId: vector.REDEEM_TX_ID, feeSompi: 368_800n, error: null });
    expect(validate(refund().serializeToSafeJSON())).toMatchObject({ valid: true, transactionId: vector.REFUND_TX_ID, feeSompi: 362_200n, error: null });
  });

  it('accepts the helper for unusual spends when nothing is unusual', () => {
    expect(validate(unusualSpend(vector.redeem, {}).serializeToSafeJSON()).valid).toBe(true);
    expect(validate(unusualSpend(vector.refund, {}).serializeToSafeJSON()).valid).toBe(true);
  });

  it.each([
    ['a wrong secret', () => buildSignedSpend({ ...vector.redeem, path: { kind: 'redeem', secret: '43'.repeat(32) }, feeSompi: 368_800n })],
    ["B's path with A's key", () => buildSignedSpend({ ...vector.redeem, privateKey: vector.key(1), feeSompi: 368_800n })],
    ["A's path with B's key", () => buildSignedSpend({ ...vector.refund, privateKey: vector.key(2), feeSompi: 362_200n })],
    ['a refund one millisecond too early', () => unusualSpend(vector.refund, { lockTime: vector.terms.expiryMs - 1n })],
    ['a refund with the maximum sequence', () => unusualSpend(vector.refund, { sequence: MAX_SEQUENCE })],
  ])('rejects %s', (_name, tx) => expect(validate(tx().serializeToSafeJSON()).valid).toBe(false));

  it('rejects a 31-byte secret even when its hash is correct', () => {
    const short = '42'.repeat(31);
    const redeemScript = buildRedeemScript({ ...vector.terms, secretHash: sha256(short) });
    const tx = unusualSpend({ ...vector.redeem, redeemScript }, { branch: `1f${short}51` });
    expect(validate(tx.serializeToSafeJSON()).valid).toBe(false);
  });

  it('rejects a changed UTXO amount', () => {
    const text = redeem().serializeToSafeJSON();
    const changed = text.replace('"amount":"10000000000"', '"amount":"10000000001"');
    expect(changed).not.toBe(text);
    expect(validate(changed).valid).toBe(false);
  });

  it('gives the complete offline result', () => {
    const run = (input: string) => checkSecretOffline(sellRecord(), vector.key(2), input, 368_800n, validate, () => NOW);
    expect(run('42'.repeat(32))).toMatchObject({ ok: true, time: { color: 'green' } });
    expect(run(createSecret().phrase)).toEqual({ ok: false, reason: 'WRONG_SECRET' });
    const otherKey = checkSecretOffline(sellRecord(), vector.key(1), '42'.repeat(32), 368_800n, validate, () => NOW);
    expect(otherKey).toMatchObject({ ok: false, reason: 'VERIFICATION_FAILED' });
  });
});

describe('whole transactions, with the fixtures of the engine repository', () => {
  const fixture = (name: string) => readFileSync(new URL(`../fixtures/engine/${name}.json`, import.meta.url), 'utf8');
  let validate: ValidateTransaction;
  beforeAll(() => {
    initSdk();
    validate = loadEngine();
  });

  it.each(['redeem_valid', 'refund_valid', 'redeem_v1_compute_budget'])('accepts %s', (name) => {
    const text = fixture(name);
    expect(validate(text)).toEqual({ valid: true, transactionId: (JSON.parse(text) as { id: string }).id, feeSompi: 368_800n, error: null });
  });
  it.each([
    ['redeem_wrong_secret', 'VerifyError'],
    ['refund_early', 'UnsatisfiedLockTime'],
  ])('rejects %s with %s', (name, code) => expect(validate(fixture(name))).toMatchObject({ valid: false, error: { code, inputIndex: 0 } }));

  interface Parts {
    id: string;
    version: number;
    inputs: { sigOpCount: number; utxo: { amount: unknown; scriptPublicKey: string } }[];
    outputs: { value: string; covenant: unknown }[];
  }
  /** Changes the valid redeem. With `newId`, the ID fits the change, so that the later checks are reached. */
  const changed = (change: (tx: Parts) => void, newId = false) => {
    const tx = JSON.parse(fixture('redeem_valid')) as Parts;
    change(tx);
    if (newId) tx.id = kaspa.Transaction.deserializeFromSafeJSON(JSON.stringify(tx)).finalize().toString();
    return validate(JSON.stringify(tx));
  };
  it.each<[string, (tx: Parts) => void, string, boolean?]>([
    ['a changed output', (tx) => (tx.outputs[0].value = '9999631201'), 'TX_ID_MISMATCH'],
    ['a changed output with a new ID', (tx) => (tx.outputs[0].value = '9999631201'), 'EvalFalse', true],
    ['a higher UTXO amount', (tx) => (tx.inputs[0].utxo.amount = '20000000000'), 'EvalFalse'],
    ['a lower UTXO amount', (tx) => (tx.inputs[0].utxo.amount = '5'), 'SPEND_TOO_HIGH'],
    ['no signature operations', (tx) => (tx.inputs[0].sigOpCount = 0), 'ExceededCommittedScriptUnits'],
    ['an unknown version', (tx) => (tx.version = 2), 'UNSUPPORTED_VERSION'],
    ['no inputs', (tx) => (tx.inputs = []), 'NO_INPUTS_OR_OUTPUTS'],
    ['no outputs', (tx) => (tx.outputs = []), 'NO_INPUTS_OR_OUTPUTS'],
    ['the same input twice', (tx) => tx.inputs.push(tx.inputs[0]), 'DUPLICATE_INPUT', true],
    ['an empty output', (tx) => (tx.outputs[0].value = '0'), 'ZERO_OUTPUT', true],
    ['a covenant in version 0', (tx) => (tx.outputs[0].covenant = { authorizingInput: 0, covenantId: '11'.repeat(32) }), 'COVENANT_IN_V0', true],
    ['an unknown script version', (tx) => (tx.inputs[0].utxo.scriptPublicKey = tx.inputs[0].utxo.scriptPublicKey.replace(/^0000/, '0001')), 'UNKNOWN_SCRIPT_VERSION'],
  ])('rejects %s', (_name, change, code, newId) => expect(changed(change, newId)).toMatchObject({ valid: false, feeSompi: null, error: { code } }));

  it.each(['', '{}', 'null', '[]', '{"version":0}'])('rejects %j without an exception', (text) => {
    expect(validate(text)).toMatchObject({ valid: false, transactionId: null, feeSompi: null });
  });
  it('treats a crash of the engine as invalid', () => {
    const broken: Engine = {
      fromTransactionInputWithScriptUnitsLimit: () => {
        throw new WebAssembly.RuntimeError('unreachable');
      },
    };
    expect(validateSignedTransaction(fixture('redeem_valid'), broken)).toMatchObject({ valid: false, error: { code: 'ENGINE_CRASH' } });
  });
  it.each(['mainnet', 'testnet-10', 'simnet'] as const)('accepts both spends on %s', (network) => {
    const destination = kaspa.Keypair.random().toAddress(network).toString();
    for (const request of [vector.redeem, vector.refund]) {
      const draft = { ...request, network, destination };
      const tx = buildSignedSpend({ ...draft, feeSompi: minimumFee(draft) * 2n });
      expect(validate(tx.serializeToSafeJSON()).valid).toBe(true);
    }
  });
});

describe('the agreed deal', () => {
  it('recognises only a spend of this contract to this address', () => {
    initSdk();
    const text = buildSignedSpend({ ...vector.redeem, feeSompi: 368_800n }).serializeToSafeJSON();
    const record = sellRecord();
    expect(isSpendOf(text, record)).toBe(true);
    const others: Partial<SellRecord>[] = [
      { destination: kaspa.Keypair.random().toAddress('testnet-10').toString() },
      { destination: null },
      { terms: { ...record.terms!, secretHash: '00'.repeat(32) } },
      { contractUtxo: { ...record.contractUtxo!, index: 1 } },
      { contractUtxo: { ...record.contractUtxo!, amountSompi: '10000000001' } },
    ];
    for (const change of others) expect(isSpendOf(text, { ...record, ...change })).toBe(false);
  });
});

const sha256 = (hex: string) => {
  expect(() => hashSecret(hex)).toThrow(); // the app refuses it, so use the SDK directly
  return kaspa.sha256FromBinary(hex);
};
