import { encodeBackup, parseBackup } from '@/core/backupText';
import { PBKDF2_ITERATIONS } from '@/core/constants';
import { hasExactKeys, type FormatError } from '@/core/encoding';
import type { NetworkId } from '@/core/htlc';
import { afterRestore, isConsistent, isExchangeRecord, isPrivateRecord } from '@/core/records';
import type { ExchangeRecord, PrivateRecord } from '@/core/types';
import { derivePasswordKey, open, randomBytes, seal } from './crypto';
import { StorageError, type StorageService } from './storage';
import type { Vault } from './vault';

export interface BackupContent {
  exchange: ExchangeRecord;
  private: PrivateRecord;
}
export type BackupError = FormatError | 'WRONG_PASSWORD' | 'NETWORK_DISABLED';
export type OpenedBackup = { ok: true; content: BackupContent } | { ok: false; error: BackupError };

/** Stored exchanges, their private parts and their backups. */
export class Exchanges {
  constructor(
    private readonly storage: StorageService,
    private readonly vault: Vault,
    private readonly networks: readonly NetworkId[],
  ) {}

  list = () => this.storage.readExchanges();
  get = (id: string): ExchangeRecord | null => this.list().exchanges.find((exchange) => exchange.id === id) ?? null;
  getPrivate = (id: string): Promise<PrivateRecord> => this.vault.openPrivate(id);

  /** Changes the public part, starting from the record as it is when the write happens. */
  async modify(id: string, next: (current: ExchangeRecord) => ExchangeRecord): Promise<void> {
    await this.storage.modify(id, (current) => {
      if (!current) throw new StorageError('NOT_FOUND');
      return next(current);
    });
  }

  /**
   * Saves both parts in one transaction and reads the private one back. Only then may the app go on to the next step.
   * `record` may be a function of the current record, for changes to an existing exchange.
   */
  async save(id: string, record: ExchangeRecord | ((current: ExchangeRecord) => ExchangeRecord), secrets: PrivateRecord): Promise<void> {
    const sealed = await this.vault.sealPrivate(id, secrets);
    const next = (current: ExchangeRecord | null) => {
      if (typeof record !== 'function') return record;
      if (!current) throw new StorageError('NOT_FOUND');
      return record(current);
    };
    await this.storage.modify(id, next, sealed);
    const stored = await this.vault.openPrivate(id);
    const same = (Object.keys(secrets) as (keyof PrivateRecord)[]).every((key) => stored[key] === secrets[key]);
    if (!same) throw new StorageError('WRITE_FAILED');
  }

  /** Deletes the keys for good. The caller has asked for the password and shown a warning. */
  remove = (id: string): Promise<void> => this.storage.remove(id);

  /** Section 6.2. Returns null if the password is not the current one: a backup must never get another password. */
  async exportBackup(id: string, password: string): Promise<string | null> {
    if (!(await this.vault.verifyPassword(password))) return null;
    const exchange = this.get(id);
    if (!exchange) throw new StorageError('UNREADABLE');
    const content: BackupContent = { exchange, private: await this.getPrivate(id) };
    const salt = randomBytes(16);
    const key = await derivePasswordKey(password, salt, PBKDF2_ITERATIONS);
    const sealed = await seal(key, new TextEncoder().encode(JSON.stringify(content)));
    const text = encodeBackup({ salt, iterations: PBKDF2_ITERATIONS, ...sealed });
    // The user is about to rely on this text, so prove that it can be restored.
    const check = await this.openBackup(text, password);
    if (!check.ok) throw new Error(`The backup cannot be restored: ${check.error}`);
    return text;
  }

  /** Decrypts and checks a backup. Nothing is stored yet. */
  async openBackup(text: string, password: string): Promise<OpenedBackup> {
    const parsed = parseBackup(text);
    if (!parsed.ok) return parsed;
    const { salt, iterations, iv, ciphertext } = parsed.value;
    const plain = await open(await derivePasswordKey(password, salt, iterations), { iv, ciphertext });
    if (!plain) return { ok: false, error: 'WRONG_PASSWORD' };
    let value: unknown;
    try {
      value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(plain));
    } catch {
      return { ok: false, error: 'INVALID' };
    }
    if (!hasExactKeys(value, ['exchange', 'private'])) return { ok: false, error: 'INVALID' };
    const { exchange, private: secrets } = value;
    const newer = (record: unknown) => ((record as { schemaVersion?: unknown } | null)?.schemaVersion ?? 1) !== 1;
    if (newer(exchange) || newer(secrets)) return { ok: false, error: 'UNKNOWN_VERSION' };
    if (!isExchangeRecord(exchange) || !isPrivateRecord(secrets)) return { ok: false, error: 'INVALID' };
    if (!this.networks.includes(exchange.network)) return { ok: false, error: 'NETWORK_DISABLED' };
    if (!isConsistent(exchange, secrets)) return { ok: false, error: 'INVALID' };
    return { ok: true, content: { exchange, private: secrets } };
  }

  /** Stores an opened backup, encrypted with this device's key. Throws if it exists and `replace` is not set. */
  async restore(content: BackupContent, replace: boolean): Promise<ExchangeRecord> {
    const record = afterRestore(content.exchange);
    if (!replace && this.get(record.id)) throw new Error('The exchange already exists');
    await this.save(record.id, record, content.private);
    return record;
  }
}
