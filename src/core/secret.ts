import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { MAX_IMPORT_LENGTH } from './constants';
import { HEX32 } from './encoding';

export interface NewSecret {
  secret: string; // 64 hex
  phrase: string; // the same 32 bytes as 24 words
  secretHash: string;
}

export const hashSecret = (secret: string): string => {
  if (!HEX32.test(secret)) throw new Error('Invalid secret');
  return kaspa.sha256FromBinary(secret);
};

/** Always random. Users must never choose the secret: B knows its hash and could guess a chosen one. */
export function createSecret(): NewSecret {
  const mnemonic = kaspa.Mnemonic.random(24);
  const { entropy: secret, phrase } = mnemonic;
  if (!HEX32.test(secret) || phrase.split(' ').length !== 24) throw new Error('Cannot create the secret');
  return { secret, phrase, secretHash: hashSecret(secret) };
}

/** The text of the QR code, also offered for copying. */
export const encodeSecret = (secret: string): string => `KOXS1:${hashSecret(secret).slice(0, 8)}:${secret}`;

export type SecretResult =
  | { ok: true; secret: string }
  | { ok: false; error: 'INVALID' | 'OTHER_EXCHANGE' | 'WRONG_SECRET' };

/** Accepts the QR text, 24 words or 64 hex characters, and compares the secret with the contract's hash. */
export function readSecret(input: string, secretHash: string): SecretResult {
  if (input.length > MAX_IMPORT_LENGTH) return { ok: false, error: 'INVALID' };
  const text = input.trim().toLowerCase();
  const compact = text.replace(/\s+/g, '');
  const tagged = /^koxs1:([0-9a-f]{8}):([0-9a-f]{64})$/.exec(compact);
  let secret: string;
  if (tagged) {
    if (tagged[1] !== secretHash.slice(0, 8)) {
      // A prefix that does not fit its own secret is damage, not another exchange.
      const intact = hashSecret(tagged[2]).startsWith(tagged[1]);
      return { ok: false, error: intact ? 'OTHER_EXCHANGE' : 'INVALID' };
    }
    secret = tagged[2];
  } else if (HEX32.test(compact)) {
    secret = compact;
  } else {
    const phrase = text.split(/\s+/).join(' ');
    if (phrase.split(' ').length !== 24 || !kaspa.Mnemonic.validate(phrase)) return { ok: false, error: 'INVALID' };
    secret = new kaspa.Mnemonic(phrase).entropy;
  }
  return hashSecret(secret) === secretHash ? { ok: true, secret } : { ok: false, error: 'WRONG_SECRET' };
}
