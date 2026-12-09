import { MAX_IMPORT_LENGTH, MAX_PBKDF2_ITERATIONS, PBKDF2_ITERATIONS } from './constants';
import { base64UrlDecode, base64UrlEncode, decodeEnvelope, encodeEnvelope, failed, hasExactKeys, type Parsed } from './encoding';

const TAG = 'KOXB1';

/** Section 6.2. The ciphertext is AES-256-GCM output, with its tag at the end. Encryption itself is in the vault. */
export interface BackupEnvelope {
  salt: Uint8Array<ArrayBuffer>; // 16 bytes
  iterations: number;
  iv: Uint8Array<ArrayBuffer>; // 12 bytes
  ciphertext: Uint8Array<ArrayBuffer>;
}

export const areIterationsAllowed = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= PBKDF2_ITERATIONS && (value as number) <= MAX_PBKDF2_ITERATIONS;

export function encodeBackup(b: BackupEnvelope): string {
  const text = encodeEnvelope(TAG, {
    salt: base64UrlEncode(b.salt),
    iterations: b.iterations,
    iv: base64UrlEncode(b.iv),
    ciphertext: base64UrlEncode(b.ciphertext),
  });
  // Never hand out a backup that this app would refuse to restore.
  if (text.length > MAX_IMPORT_LENGTH) throw new Error('The backup is too large');
  return text;
}

export function parseBackup(text: string): Parsed<BackupEnvelope> {
  const decoded = decodeEnvelope(TAG, text);
  if (!decoded.ok) return decoded;
  const value = decoded.value;
  if (!hasExactKeys(value, ['salt', 'iterations', 'iv', 'ciphertext'])) return failed('INVALID');
  const bytes = (field: unknown) => (typeof field === 'string' ? base64UrlDecode(field) : null);
  const salt = bytes(value.salt);
  const iv = bytes(value.iv);
  const ciphertext = bytes(value.ciphertext);
  const { iterations } = value;
  if (salt?.length !== 16 || iv?.length !== 12 || !ciphertext || ciphertext.length <= 16) return failed('INVALID');
  if (!areIterationsAllowed(iterations)) return failed('INVALID');
  return { ok: true, value: { salt, iterations, iv, ciphertext } };
}
