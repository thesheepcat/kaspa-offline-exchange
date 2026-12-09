import { isExchangeRecord } from '@/core/records';
import type { ExchangeRecord } from '@/core/types';
import type { Database } from './database';

type Versioned = { schemaVersion: 1 } & Record<string, unknown>;
type Changes = Map<string, string | null>;

export class StorageError extends Error {
  constructor(readonly reason: 'WRITE_FAILED' | 'UNREADABLE' | 'NOT_FOUND') {
    super(reason);
  }
}

const VAULT = 'kox_vault';
const SETTINGS = 'kox_settings';
const EXCHANGES = 'kox_exchanges';
const privateKey = (id: string) => `kox_private_${id}`;

/**
 * The only code that uses the database. It never deletes or overwrites data that it cannot read, because that data may
 * come from a newer version of the app and hold the only copy of a key.
 *
 * Reads come from a copy in memory, which changes only after a write has reached the disk. Writes run one after another.
 */
export class StorageService {
  private data: ReadonlyMap<string, string> = new Map();
  private queue: Promise<unknown> = Promise.resolve();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly database: Database) {}

  async open(): Promise<void> {
    this.data = await this.database.load();
  }

  /** Calls the listener after every successful write. */
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  /** Changes identity with every write. */
  snapshot = (): unknown => this.data;

  /** `prepare` runs when all earlier writes are finished, so it sees the current data. */
  private change(prepare: () => Changes): Promise<void> {
    const task = this.queue.then(async () => {
      const changes = prepare();
      if (changes.size === 0) return;
      try {
        await this.database.write(changes);
      } catch {
        throw new StorageError('WRITE_FAILED');
      }
      const stored = await this.database.load();
      for (const [key, value] of changes) {
        if ((stored.get(key) ?? null) !== value) throw new StorageError('WRITE_FAILED');
      }
      this.data = stored;
      this.listeners.forEach((listener) => listener());
    });
    this.queue = task.catch(() => undefined);
    return task;
  }

  private read(key: string): Versioned | null {
    const text = this.data.get(key);
    if (text === undefined) return null;
    try {
      const value = JSON.parse(text) as Versioned | null;
      if (value?.schemaVersion === 1) return value;
    } catch {
      // Not JSON: reported below.
    }
    throw new StorageError('UNREADABLE');
  }

  /** The new text of a record, after checking that the old one may be replaced. */
  private entry(key: string, value: Versioned): [string, string] {
    this.read(key);
    return [key, JSON.stringify(value)];
  }

  readVault = () => this.read(VAULT);
  writeVault = (value: Versioned) => this.change(() => new Map([this.entry(VAULT, value)]));

  readSettings(): Record<string, unknown> | null {
    try {
      return this.read(SETTINGS);
    } catch {
      return null;
    }
  }
  writeSettings = (value: object) => this.change(() => new Map([[SETTINGS, JSON.stringify(value)]]));

  readPrivate = (id: string) => this.read(privateKey(id));

  private readEntries(): unknown[] {
    const value = this.read(EXCHANGES);
    if (!value) return [];
    if (!Array.isArray(value.exchanges)) throw new StorageError('UNREADABLE');
    return value.exchanges;
  }

  /** `unreadable` counts the entries of unknown versions. They stay stored. */
  readExchanges(): { exchanges: ExchangeRecord[]; unreadable: number } {
    const entries = this.readEntries();
    const exchanges = entries.filter(isExchangeRecord);
    return { exchanges, unreadable: entries.length - exchanges.length };
  }

  private find(id: string): { entries: unknown[]; index: number; current: ExchangeRecord | null } {
    const entries = this.readEntries();
    const index = entries.findIndex((entry) => (entry as { id?: unknown } | null)?.id === id);
    const current = entries[index];
    if (index < 0) return { entries, index: entries.length, current: null };
    if (!isExchangeRecord(current)) throw new StorageError('UNREADABLE');
    return { entries, index, current };
  }

  /**
   * Replaces an exchange, and its private part if given, in one transaction. `next` gets the record as it is now, or
   * null if there is none. It may return the same record to change nothing, or throw to stop.
   */
  async modify(id: string, next: (current: ExchangeRecord | null) => ExchangeRecord, sealed?: Versioned): Promise<void> {
    await this.change(() => {
      const { entries, index, current } = this.find(id);
      const record = next(current);
      const changes: Changes = new Map();
      if (record !== current) {
        entries[index] = record;
        changes.set(...this.entry(EXCHANGES, { schemaVersion: 1, exchanges: entries }));
      }
      if (sealed) changes.set(...this.entry(privateKey(id), sealed));
      return changes;
    });
  }

  remove(id: string): Promise<void> {
    return this.change(() => {
      const { entries, index, current } = this.find(id);
      if (!current) throw new StorageError('NOT_FOUND');
      entries.splice(index, 1);
      return new Map([this.entry(EXCHANGES, { schemaVersion: 1, exchanges: entries }), [privateKey(id), null]]);
    });
  }
}
