type Bytes = Uint8Array<ArrayBuffer>;

export interface Sealed {
  iv: Bytes; // 12 bytes, new for every encryption
  ciphertext: Bytes; // with the authentication tag at the end
}

export const randomBytes = (length: number): Bytes => crypto.getRandomValues(new Uint8Array(length));

/** PBKDF2-SHA-256, section 6.1. NFC makes the same password work on keyboards that compose accents differently. */
export async function derivePasswordKey(password: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  const bytes = new TextEncoder().encode(password.normalize('NFC'));
  const material = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export const importDataKey = (raw: Bytes): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

const parameters = (iv: Bytes, context?: string): AesGcmParams =>
  context === undefined ? { name: 'AES-GCM', iv } : { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(context) };

/** AES-256-GCM. `context` is authenticated but not encrypted, and must be the same when opening. */
export async function seal(key: CryptoKey, plain: Bytes, context?: string): Promise<Sealed> {
  const iv = randomBytes(12);
  return { iv, ciphertext: new Uint8Array(await crypto.subtle.encrypt(parameters(iv, context), key, plain)) };
}

/** Returns null if the key or the context is wrong, or the data was changed. */
export async function open(key: CryptoKey, { iv, ciphertext }: Sealed, context?: string): Promise<Bytes | null> {
  try {
    return new Uint8Array(await crypto.subtle.decrypt(parameters(iv, context), key, ciphertext));
  } catch {
    return null;
  }
}
