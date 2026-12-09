import { areIterationsAllowed } from '@/core/backupText';
import { MIN_PASSWORD_LENGTH, PBKDF2_ITERATIONS } from '@/core/constants';
import { base64UrlDecode, base64UrlEncode } from '@/core/encoding';
import { isPrivateRecord } from '@/core/records';
import type { PrivateRecord } from '@/core/types';
import { derivePasswordKey, importDataKey, open, randomBytes, seal, type Sealed } from './crypto';
import { StorageError, type StorageService } from './storage';

export type VaultStatus = 'new' | 'locked' | 'unlocked' | 'unreadable';

export class LockedError extends Error {}

export const isPasswordLongEnough = (password: string): boolean => [...password].length >= MIN_PASSWORD_LENGTH;

const toText = ({ iv, ciphertext }: Sealed) => ({ iv: base64UrlEncode(iv), ciphertext: base64UrlEncode(ciphertext) });

function toSealed(value: Record<string, unknown>): Sealed {
  const iv = typeof value.iv === 'string' ? base64UrlDecode(value.iv) : null;
  const ciphertext = typeof value.ciphertext === 'string' ? base64UrlDecode(value.ciphertext) : null;
  if (iv?.length !== 12 || !ciphertext) throw new StorageError('UNREADABLE');
  return { iv, ciphertext };
}

/**
 * Section 6.1: the password encrypts a random data key, and the data key encrypts each private record.
 * While unlocked, the data key is in memory only, as a key that cannot be exported.
 */
export class Vault {
  private dataKey: CryptoKey | null = null;

  constructor(private readonly storage: StorageService) {}

  get status(): VaultStatus {
    if (this.dataKey) return 'unlocked';
    try {
      const stored = this.readVault();
      return stored ? 'locked' : 'new';
    } catch {
      return 'unreadable';
    }
  }

  private readVault() {
    const value = this.storage.readVault();
    if (!value) return null;
    const salt = typeof value.salt === 'string' ? base64UrlDecode(value.salt) : null;
    const { iterations } = value;
    if (salt?.length !== 16 || !areIterationsAllowed(iterations)) throw new StorageError('UNREADABLE');
    return { salt, iterations, wrapped: toSealed(value) };
  }

  /** Encrypts the data key with a password, and stores it once it is proven to open again. */
  private async wrap(raw: Uint8Array<ArrayBuffer>, password: string): Promise<void> {
    if (!isPasswordLongEnough(password)) throw new Error('The password is too short');
    const salt = randomBytes(16);
    const key = await derivePasswordKey(password, salt, PBKDF2_ITERATIONS);
    const wrapped = await seal(key, raw);
    const opened = await open(key, wrapped);
    if (!opened || base64UrlEncode(opened) !== base64UrlEncode(raw)) throw new Error('Cannot encrypt the data key');
    opened.fill(0);
    await this.storage.writeVault({ schemaVersion: 1, salt: base64UrlEncode(salt), iterations: PBKDF2_ITERATIONS, ...toText(wrapped) });
  }

  /** The raw data key, or null for a wrong password. The caller must clear it. */
  private async unwrap(password: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const stored = this.readVault();
    if (!stored) throw new Error('No password is set');
    const raw = await open(await derivePasswordKey(password, stored.salt, stored.iterations), stored.wrapped);
    if (raw && raw.length !== 32) throw new StorageError('UNREADABLE');
    return raw;
  }

  async create(password: string): Promise<void> {
    if (this.status !== 'new') throw new Error('A password is already set');
    const raw = randomBytes(32);
    try {
      const dataKey = await importDataKey(raw);
      await this.wrap(raw, password);
      this.dataKey = dataKey;
    } finally {
      raw.fill(0);
    }
  }

  async unlock(password: string): Promise<boolean> {
    const raw = await this.unwrap(password);
    if (!raw) return false;
    this.dataKey = await importDataKey(raw);
    raw.fill(0);
    return true;
  }

  lock(): void {
    this.dataKey = null;
  }

  /** Asked again before a key or the secret is shown, and before a backup is made. */
  async verifyPassword(password: string): Promise<boolean> {
    const raw = await this.unwrap(password);
    raw?.fill(0);
    return raw !== null;
  }

  /** Only the data key is encrypted again. Returns false if the current password is wrong. */
  async changePassword(current: string, next: string): Promise<boolean> {
    const raw = await this.unwrap(current);
    if (!raw) return false;
    try {
      await this.wrap(raw, next);
      return true;
    } finally {
      raw.fill(0);
    }
  }

  async sealPrivate(id: string, record: PrivateRecord) {
    if (!this.dataKey) throw new LockedError();
    const plain = new TextEncoder().encode(JSON.stringify(record));
    return { schemaVersion: 1, ...toText(await seal(this.dataKey, plain, id)) } as const;
  }

  async openPrivate(id: string): Promise<PrivateRecord> {
    if (!this.dataKey) throw new LockedError();
    const stored = this.storage.readPrivate(id);
    const plain = stored && (await open(this.dataKey, toSealed(stored), id));
    if (!plain) throw new StorageError('UNREADABLE');
    const record: unknown = JSON.parse(new TextDecoder().decode(plain));
    if (!isPrivateRecord(record)) throw new StorageError('UNREADABLE');
    return record;
  }
}
