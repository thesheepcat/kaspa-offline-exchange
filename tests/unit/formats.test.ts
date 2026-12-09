import { beforeAll, describe, expect, it } from 'vitest';
import { parseDestination, recipientKeyFromAddress } from '@/core/addresses';
import { encodeBackup, parseBackup } from '@/core/backupText';
import { checkContract, encodeContract, parseContract, type ContractPayload } from '@/core/contractText';
import { base64UrlDecode, base64UrlEncode, encodeEnvelope } from '@/core/encoding';
import { buildSignedSpend } from '@/core/htlc';
import { createSecret, encodeSecret, hashSecret, readSecret } from '@/core/secret';
import * as vector from '@/core/testVector';
import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { initSdk, NOW, sellRecord } from '../helpers';

beforeAll(initSdk);

const payload: ContractPayload = {
  v: 1,
  template: 'htlc-v1',
  network: 'testnet-10',
  description: 'Bicycle 🚲',
  amountSompi: '10000000000',
  ...vector.terms,
  expiryMs: '1800000000000',
  contractAddress: vector.CONTRACT_ADDRESS,
  outpoint: { transactionId: '11'.repeat(32), index: 0 },
};
const DAY = 86_400_000;

describe('contract text', () => {
  it('survives a round trip and surrounding whitespace', () => {
    const text = encodeContract(payload);
    expect(text).toMatch(/^KOX1\.[A-Za-z0-9_-]+\.[0-9a-f]{8}$/);
    expect(parseContract(`\n ${text}\t`)).toEqual({ ok: true, value: payload });
    expect(checkContract(payload, sellRecord(), NOW)).toEqual([]);
  });

  it('never contains extra fields', () => {
    const text = encodeContract({ ...payload, secret: '42'.repeat(32), privateKey: vector.key(1) } as ContractPayload);
    expect(text).toBe(encodeContract(payload));
  });

  it('rejects every cut-off text', () => {
    const text = encodeContract(payload);
    for (let length = 0; length < text.length; length++) expect(parseContract(text.slice(0, length)).ok).toBe(false);
  });

  it.each([
    ['wrong checksum', () => encodeContract(payload).replace(/.$/, (c) => (c === '0' ? '1' : '0')), 'DAMAGED'],
    ['oversized', () => 'KOX1.'.padEnd(10_241, 'A'), 'TOO_LARGE'],
    ['newer format', () => encodeContract(payload).replace('KOX1', 'KOX2'), 'UNKNOWN_VERSION'],
    ['newer payload', () => encodeEnvelope('KOX1', { ...payload, v: 2 }), 'UNKNOWN_VERSION'],
    ['newer template', () => encodeEnvelope('KOX1', { ...payload, template: 'htlc-v2' }), 'UNKNOWN_VERSION'],
    ['a backup', () => encodeContract(payload).replace('KOX1', 'KOXB1'), 'WRONG_TYPE'],
    ['a secret', () => encodeSecret('42'.repeat(32)), 'WRONG_TYPE'],
    ['simnet', () => encodeContract({ ...payload, network: 'simnet' }), 'INVALID'],
    ['an array', () => encodeEnvelope('KOX1', [payload]), 'INVALID'],
    ['null', () => encodeEnvelope('KOX1', null), 'INVALID'],
  ])('rejects %s', (_name, text, error) => expect(parseContract(text())).toEqual({ ok: false, error }));

  it.each<[string, Record<string, unknown>]>([
    ['extra field', { secret: 'x' }],
    ['missing field', { description: undefined }],
    ['number as amount', { amountSompi: 10000000000 }],
    ['amount below 1 KAS', { amountSompi: '99999999' }],
    ['amount above 10,000,000 KAS', { amountSompi: '1000000000000001' }],
    ['leading zero', { amountSompi: '010000000000' }],
    ['negative amount', { amountSompi: '-10000000000' }],
    ['uppercase hex', { secretHash: vector.terms.secretHash.toUpperCase() }],
    ['short hash', { secretHash: vector.terms.secretHash.slice(2) }],
    ['expiry as DAA score', { expiryMs: '499999999999' }],
    ['huge expiry', { expiryMs: '99999999999999999999' }],
    ['long description', { description: 'x'.repeat(81) }],
    ['fractional index', { outpoint: { transactionId: '11'.repeat(32), index: 0.5 } }],
    ['negative index', { outpoint: { transactionId: '11'.repeat(32), index: -1 } }],
    ['extra outpoint field', { outpoint: { transactionId: '11'.repeat(32), index: 0, x: 1 } }],
  ])('rejects %s', (_name, change) => {
    expect(parseContract(encodeEnvelope('KOX1', { ...payload, ...change }))).toEqual({ ok: false, error: 'INVALID' });
  });

  it.each<[keyof ContractPayload, Partial<ContractPayload>, string]>([
    ['network', { network: 'mainnet' }, 'WRONG_NETWORK'],
    ['amountSompi', { amountSompi: '9999999999' }, 'AMOUNT_TOO_LOW'],
    ['secretHash', { secretHash: '00'.repeat(32) }, 'ADDRESS_MISMATCH'],
    ['recipientPubKey', { recipientPubKey: vector.terms.refundPubKey }, 'WRONG_RECIPIENT'],
    ['refundPubKey', { refundPubKey: vector.terms.recipientPubKey }, 'ADDRESS_MISMATCH'],
    ['expiryMs', { expiryMs: '1800000000001' }, 'ADDRESS_MISMATCH'],
    ['contractAddress', { contractAddress: vector.DESTINATION }, 'ADDRESS_MISMATCH'],
  ])('detects a changed %s offline', (_field, change, problem) => {
    // A higher amount and a changed outpoint are only visible on the chain: see the state tests.
    expect(checkContract({ ...payload, ...change }, sellRecord(), NOW)).toContain(problem);
  });

  it('checks the expiry at its exact limits', () => {
    const expiry = Number(payload.expiryMs);
    expect(checkContract(payload, sellRecord(), expiry - 1)).toEqual([]);
    expect(checkContract(payload, sellRecord(), expiry)).toEqual(['EXPIRED']);
    expect(checkContract(payload, sellRecord(), expiry - 31 * DAY)).toEqual([]);
    expect(checkContract(payload, sellRecord(), expiry - 31 * DAY - 1)).toEqual(['EXPIRY_TOO_FAR']);
  });
});

describe('secret', () => {
  const secret = '42'.repeat(32);
  const { secretHash } = vector.terms;

  it('creates random secrets whose words give the same bytes', () => {
    const [a, b] = [createSecret(), createSecret()];
    expect(a.secret).not.toBe(b.secret);
    for (const input of [a.secret, a.phrase, encodeSecret(a.secret)]) {
      expect(readSecret(input, a.secretHash)).toEqual({ ok: true, secret: a.secret });
    }
  });

  it('ignores case and whitespace in every form', () => {
    const { phrase, secret: random, secretHash: hash } = createSecret();
    expect(encodeSecret(secret)).toBe(`KOXS1:425ed4e4:${secret}`);
    const broken = ` ${encodeSecret(random).toLowerCase().replace(/(.{20})/g, '$1\n')} `;
    for (const input of [broken, random.toUpperCase(), `\n${phrase.toUpperCase().replaceAll(' ', ' \n ')}\t`]) {
      expect(readSecret(input, hash)).toEqual({ ok: true, secret: random });
    }
  });

  it('tells a wrong secret, another exchange and damaged input apart', () => {
    const other = createSecret();
    const error = (input: string) => {
      const result = readSecret(input, secretHash);
      return result.ok ? null : result.error;
    };
    expect(error(other.secret)).toBe('WRONG_SECRET');
    expect(error(other.phrase)).toBe('WRONG_SECRET');
    expect(error(`KOXS1:425ed4e4:${other.secret}`)).toBe('WRONG_SECRET');
    expect(error(encodeSecret(other.secret))).toBe('OTHER_EXCHANGE');
    expect(error(`KOXS1:00000000:${secret}`)).toBe('INVALID');
    expect(error(encodeSecret(secret).slice(0, -1))).toBe('INVALID');
    expect(error(encodeSecret(secret).replace('KOXS1', 'KOXS2'))).toBe('INVALID');
    expect(error(secret.slice(2))).toBe('INVALID');
    expect(error(other.phrase.split(' ').slice(1).join(' '))).toBe('INVALID');
    expect(error(kaspa.Mnemonic.random(12).phrase)).toBe('INVALID');
    expect(error('')).toBe('INVALID');
    expect(error(secret.padEnd(10_241))).toBe('INVALID');
  });

  it('hashes only complete secrets', () => {
    expect(hashSecret(secret)).toBe(secretHash);
    expect(() => hashSecret('42'.repeat(31))).toThrow();
  });
});

describe('backup text', () => {
  const envelope = {
    salt: new Uint8Array(16).fill(1),
    iterations: 600_000,
    iv: new Uint8Array(12).fill(2),
    ciphertext: new Uint8Array(100).fill(3),
  };
  const raw = { salt: base64UrlEncode(envelope.salt), iterations: 600_000, iv: base64UrlEncode(envelope.iv), ciphertext: 'AAAA'.repeat(9) };

  it('survives a round trip', () => {
    expect(parseBackup(` ${encodeBackup(envelope)}\n`)).toEqual({ ok: true, value: envelope });
    expect(parseBackup(encodeEnvelope('KOXB1', raw)).ok).toBe(true);
  });

  it('has room for the largest exchange', () => {
    const signedTx = buildSignedSpend({ ...vector.redeem, feeSompi: 368_800n }).serializeToSafeJSON();
    const { phrase } = createSecret();
    const content = JSON.stringify({
      exchange: sellRecord({ description: '🚲'.repeat(80), submittedTxId: '11'.repeat(32) }),
      private: { schemaVersion: 1, privateKey: vector.key(1), secret: '42'.repeat(32), secretPhrase: phrase, signedTx },
    });
    const size = new TextEncoder().encode(content).length + 16;
    expect(encodeBackup({ ...envelope, ciphertext: new Uint8Array(size) }).length).toBeLessThan(10_240);
    expect(() => encodeBackup({ ...envelope, ciphertext: new Uint8Array(10_000) })).toThrow('too large');
  });

  it.each([
    ['cut-off text', () => encodeBackup(envelope).slice(0, -20), 'DAMAGED'],
    ['a newer version', () => encodeBackup(envelope).replace('KOXB1', 'KOXB2'), 'UNKNOWN_VERSION'],
    ['a contract', () => encodeContract(payload), 'WRONG_TYPE'],
    ['oversized text', () => 'KOXB1.'.padEnd(10_241, 'A'), 'TOO_LARGE'],
    ['few iterations', () => encodeEnvelope('KOXB1', { ...raw, iterations: 1 }), 'INVALID'],
    ['endless iterations', () => encodeEnvelope('KOXB1', { ...raw, iterations: 1e12 }), 'INVALID'],
    ['a short IV', () => encodeEnvelope('KOXB1', { ...raw, iv: 'AAAA' }), 'INVALID'],
    ['an extra field', () => encodeEnvelope('KOXB1', { ...raw, x: 1 }), 'INVALID'],
  ])('rejects %s', (_name, text, error) => expect(parseBackup(text())).toEqual({ ok: false, error }));
});

describe('base64url', () => {
  it('accepts only the canonical form', () => {
    expect(base64UrlDecode('-_8')).toEqual(new Uint8Array([251, 255]));
    for (const text of ['-_9', '+/8', '-_8=', 'A', 'A A']) expect(base64UrlDecode(text)).toBeNull();
  });
});

describe('addresses', () => {
  const own = new Array<string>();
  it("accepts only a public key address as B's temporary address", () => {
    const address = new kaspa.PrivateKey(vector.key(2)).toAddress('testnet-10').toString();
    expect(recipientKeyFromAddress(` ${address} `, 'testnet-10')).toBe(vector.terms.recipientPubKey);
    expect(recipientKeyFromAddress(address, 'mainnet')).toBeNull();
    expect(recipientKeyFromAddress(vector.CONTRACT_ADDRESS, 'testnet-10')).toBeNull();
    const ecdsa = kaspa.Keypair.random().toAddressECDSA('testnet-10').toString();
    expect(recipientKeyFromAddress(ecdsa, 'testnet-10')).toBeNull();
    expect(recipientKeyFromAddress('', 'testnet-10')).toBeNull();
  });

  it('keeps only the address of a payment QR code and refuses forbidden ones', () => {
    expect(parseDestination(`${vector.DESTINATION}?amount=1&label=x`, 'testnet-10', own)).toBe(vector.DESTINATION);
    expect(parseDestination(vector.DESTINATION, 'testnet-10', [vector.DESTINATION])).toBeNull();
    expect(parseDestination(vector.DESTINATION, 'mainnet', own)).toBeNull();
    expect(parseDestination(vector.DESTINATION.slice(0, -1), 'testnet-10', own)).toBeNull();
  });
});
