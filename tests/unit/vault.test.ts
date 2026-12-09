import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { encodeBackup, parseBackup } from '@/core/backupText';
import { base64UrlDecode, base64UrlEncode } from '@/core/encoding';
import { createSecret } from '@/core/secret';
import { updateBuy } from '@/core/states';
import * as vector from '@/core/testVector';
import type { ExchangeRecord, PrivateRecord } from '@/core/types';
import { derivePasswordKey, seal } from '@/services/crypto';
import { Exchanges, type BackupContent } from '@/services/exchanges';
import { StorageService } from '@/services/storage';
import { LockedError, Vault } from '@/services/vault';
import * as kaspa from '@/wasm/kaspa/kaspa.js';
import fixture from '../fixtures/backup-v1.json';
import { buyRecord, initSdk, MemoryDatabase, sellRecord } from '../helpers';

beforeAll(initSdk);

const PASSWORD = 'correct horse';
const OTHER = 'another password';

async function device(store = new MemoryDatabase()) {
  const storage = new StorageService(store);
  await storage.open();
  const vault = new Vault(storage);
  return { store, storage, vault, exchanges: new Exchanges(storage, vault, ['testnet-10']) };
}
async function readyDevice(password = PASSWORD) {
  const result = await device();
  await result.vault.create(password);
  return result;
}

/** A buyer's exchange with a real random secret, as it is when the first backup is made. */
function draft(): BackupContent & { exchange: ExchangeRecord } {
  const { secret, phrase, secretHash } = createSecret();
  return {
    exchange: buyRecord({ state: 'DRAFT', backupConfirmed: false, contractUtxo: null, lastCheck: null, destination: null, terms: { ...buyRecord().terms!, secretHash } }),
    private: { schemaVersion: 1, privateKey: vector.key(1), secret, secretPhrase: phrase, signedTx: null },
  };
}
const sellerSecrets: PrivateRecord = { schemaVersion: 1, privateKey: vector.key(2), secret: null, secretPhrase: null, signedTx: null };

describe('password', () => {
  it('unlocks with the right password only', async () => {
    const { store, vault } = await readyDevice();
    expect(vault.status).toBe('unlocked');
    const next = (await device(store)).vault;
    expect(next.status).toBe('locked');
    expect(await next.unlock(OTHER)).toBe(false);
    expect(next.status).toBe('locked');
    expect(await next.unlock(PASSWORD)).toBe(true);
    next.lock();
    expect(next.status).toBe('locked');
  });

  it('needs 10 characters and is never replaced by a second setup', async () => {
    const { vault } = await device();
    await expect(vault.create('123456789')).rejects.toThrow('too short');
    expect(vault.status).toBe('new');
    await vault.create('1234567890');
    await expect(vault.create(PASSWORD)).rejects.toThrow('already set');
  });

  it('treats composed and decomposed accents as the same password', async () => {
    const { vault } = await readyDevice('perché-però'.normalize('NFC'));
    expect(await vault.verifyPassword('perché-però'.normalize('NFD'))).toBe(true);
  });

  it('changes by encrypting only the data key again', async () => {
    const { store, vault, exchanges } = await readyDevice();
    const { exchange, private: secrets } = draft();
    await exchanges.save(exchange.id, exchange, secrets);
    const before = new Map(store.data);
    expect(await vault.changePassword(OTHER, 'new password')).toBe(false);
    expect(store.data).toEqual(before);
    await expect(vault.changePassword(PASSWORD, 'short')).rejects.toThrow('too short');
    expect(await vault.changePassword(PASSWORD, OTHER)).toBe(true);
    const changed = [...store.data].filter(([key, value]) => before.get(key) !== value).map(([key]) => key);
    expect(changed).toEqual(['kox_vault']);
    const next = await device(store);
    expect(await next.vault.unlock(PASSWORD)).toBe(false);
    expect(await next.vault.unlock(OTHER)).toBe(true);
    expect(await next.exchanges.getPrivate(exchange.id)).toEqual(secrets);
  });

  it('keeps the old password when the change cannot be stored', async () => {
    const { store, vault } = await readyDevice();
    store.mode = 'fails';
    await expect(vault.changePassword(PASSWORD, OTHER)).rejects.toMatchObject({ reason: 'WRITE_FAILED' });
    expect(await vault.verifyPassword(PASSWORD)).toBe(true);
  });
});

describe('private records', () => {
  it('are stored encrypted, with a new IV for every write', async () => {
    const { store, exchanges } = await readyDevice();
    const { exchange, private: secrets } = draft();
    await exchanges.save(exchange.id, exchange, secrets);
    const first = store.data.get(`kox_private_${exchange.id}`);
    await exchanges.save(exchange.id, exchange, secrets);
    expect(store.data.get(`kox_private_${exchange.id}`)).not.toBe(first);
    const everything = [...store.data.values()].join('\n');
    for (const value of [secrets.privateKey, secrets.secret!, secrets.secretPhrase!, PASSWORD]) {
      expect(everything).not.toContain(value);
      expect(everything).not.toContain(base64UrlEncode(new TextEncoder().encode(value)));
    }
  });

  it('cannot be read while locked', async () => {
    const { vault, exchanges } = await readyDevice();
    const { exchange, private: secrets } = draft();
    await exchanges.save(exchange.id, exchange, secrets);
    vault.lock();
    await expect(exchanges.getPrivate(exchange.id)).rejects.toBeInstanceOf(LockedError);
    await expect(exchanges.save(exchange.id, exchange, secrets)).rejects.toBeInstanceOf(LockedError);
  });

  it('are rejected when changed or moved to another exchange', async () => {
    const { store, storage, exchanges } = await readyDevice();
    const { exchange, private: secrets } = draft();
    await exchanges.save(exchange.id, exchange, secrets);
    const key = `kox_private_${exchange.id}`;
    const text = store.data.get(key)!;
    const other = '11111111-1111-4111-8111-111111111111';
    store.data.set(`kox_private_${other}`, text);
    await storage.open();
    await expect(exchanges.getPrivate(other)).rejects.toMatchObject({ reason: 'UNREADABLE' });

    const stored = JSON.parse(text) as { ciphertext: string };
    const bytes = base64UrlDecode(stored.ciphertext)!;
    bytes[0] ^= 1;
    store.data.set(key, JSON.stringify({ ...stored, ciphertext: base64UrlEncode(bytes) }));
    await storage.open();
    await expect(exchanges.getPrivate(exchange.id)).rejects.toMatchObject({ reason: 'UNREADABLE' });
  });
});

describe('storage', () => {
  it.each(['fails', 'drops'] as const)('changes nothing when a write %s', async (mode) => {
    const { store, vault, exchanges } = await readyDevice();
    const { exchange, private: secrets } = draft();
    await exchanges.save(exchange.id, exchange, secrets);
    store.mode = mode;
    const renamed = { ...exchange, description: 'new' };
    const failure = { reason: 'WRITE_FAILED' };
    await expect(exchanges.save(exchange.id, renamed, secrets)).rejects.toMatchObject(failure);
    await expect(exchanges.modify(exchange.id, () => renamed)).rejects.toMatchObject(failure);
    await expect(exchanges.remove(exchange.id)).rejects.toMatchObject(failure);
    expect(exchanges.get(exchange.id)).toEqual(exchange);
    expect(await exchanges.getPrivate(exchange.id)).toEqual(secrets);
    const fresh = await device(Object.assign(new MemoryDatabase(), { mode }));
    await expect(fresh.vault.create(PASSWORD)).rejects.toMatchObject(failure);
    expect([fresh.vault.status, vault.status]).toEqual(['new', 'unlocked']);
    store.mode = 'ok'; // a failed write does not block the next one
    await exchanges.modify(exchange.id, () => renamed);
    expect(exchanges.get(exchange.id)).toEqual(renamed);
  });

  it('loses no update when several run at once', async () => {
    const { exchanges } = await readyDevice();
    const ids = ['1', '2', '3'].map((n) => `${n.repeat(8)}-1111-4111-8111-111111111111`);
    await Promise.all(ids.map((id) => exchanges.save(id, { ...draft().exchange, id }, draft().private)));
    expect(exchanges.list().exchanges.map(({ id }) => id).sort()).toEqual(ids);
    const append = (text: string) => exchanges.modify(ids[0], (current) => ({ ...current, description: current.description + text }));
    await Promise.all(['a', 'b', 'c'].map(append));
    expect(exchanges.get(ids[0])?.description).toBe('Bicycleabc');
  });

  it('deletes both parts of one exchange only', async () => {
    const { store, exchanges } = await readyDevice();
    const other = '11111111-1111-4111-8111-111111111111';
    const { exchange, private: secrets } = draft();
    await exchanges.save(exchange.id, exchange, secrets);
    await exchanges.save(other, { ...exchange, id: other }, secrets);
    await exchanges.remove(exchange.id);
    expect([...store.data.keys()].sort()).toEqual(['kox_exchanges', `kox_private_${other}`, 'kox_vault']);
    expect(exchanges.list().exchanges.map(({ id }) => id)).toEqual([other]);
    await expect(exchanges.remove(exchange.id)).rejects.toMatchObject({ reason: 'NOT_FOUND' });
  });

  it('never touches data of an unknown version', async () => {
    const { store, storage, exchanges } = await readyDevice();
    const newer = { ...sellRecord({ id: '22222222-2222-4222-8222-222222222222' }), schemaVersion: 2, extra: true };
    store.data.set('kox_exchanges', JSON.stringify({ schemaVersion: 1, exchanges: [newer] }));
    await storage.open();
    const { exchange, private: secrets } = draft();
    await exchanges.save(exchange.id, exchange, secrets);
    expect(exchanges.list()).toEqual({ exchanges: [exchange], unreadable: 1 });
    expect((JSON.parse(store.data.get('kox_exchanges')!) as { exchanges: unknown[] }).exchanges[0]).toEqual(newer);
    await expect(exchanges.modify(newer.id, (current) => current)).rejects.toThrow('UNREADABLE');
    await expect(exchanges.remove(newer.id)).rejects.toThrow('UNREADABLE');

    for (const text of ['{"schemaVersion":2}', 'not json', 'null']) {
      store.data.set('kox_exchanges', text);
      await storage.open();
      await expect(exchanges.save(exchange.id, exchange, secrets)).rejects.toThrow('UNREADABLE');
      expect(store.data.get('kox_exchanges')).toBe(text);
      const database = new MemoryDatabase();
      database.data.set('kox_vault', text);
      const other = await device(database);
      expect(other.vault.status).toBe('unreadable');
      await expect(other.vault.create(PASSWORD)).rejects.toThrow();
      expect(database.data.get('kox_vault')).toBe(text);
    }
  });
});

describe('backup (section 6.2)', () => {
  it('restores on an empty device with another password', async () => {
    const a = await readyDevice();
    const { exchange, private: secrets } = draft();
    await a.exchanges.save(exchange.id, exchange, secrets);
    const text = (await a.exchanges.exportBackup(exchange.id, PASSWORD))!;
    expect(text).toMatch(/^KOXB1\./);

    const b = await readyDevice(OTHER);
    expect(await b.exchanges.openBackup(text, OTHER)).toEqual({ ok: false, error: 'WRONG_PASSWORD' });
    const opened = await b.exchanges.openBackup(` ${text}\n`, PASSWORD);
    if (!opened.ok) throw new Error(opened.error);
    expect(b.exchanges.list().exchanges).toEqual([]); // opening stores nothing
    await b.exchanges.restore(opened.content, false);
    const again = await device(b.store);
    await again.vault.unlock(OTHER);
    expect(await again.exchanges.getPrivate(exchange.id)).toEqual(secrets);
  });

  it("lets A find the refund with the first backup alone", async () => {
    const { exchanges } = await readyDevice();
    const { exchange, private: secrets } = draft();
    const restored = await exchanges.restore({ exchange, private: secrets }, false);
    expect(restored).toMatchObject({ state: 'AWAITING_FUNDS', backupConfirmed: true });
    if (restored.role !== 'buy') throw new Error();
    const utxo = { transactionId: '11'.repeat(32), index: 0, amount: 10_000_000_000n, blockDaaScore: 1000n, isCoinbase: false };
    const time = Number(restored.terms!.expiryMs) + 1;
    const check = { nodeUrl: 'ws://n', deviceTimeMs: time, pastMedianTimeMs: String(time), virtualDaaScore: '7000' };
    const { record } = updateBuy(restored, { check, contractUtxos: [utxo], ownOutput: null, ownTxInMempool: false });
    expect(record).toMatchObject({ state: 'REFUND_AVAILABLE', contractUtxo: { transactionId: utxo.transactionId } });
  });

  it('needs a new online check before B is ready', async () => {
    const { exchanges } = await readyDevice();
    const restore = (record: ExchangeRecord) => exchanges.restore({ exchange: record, private: sellerSecrets }, true);
    expect(await restore(sellRecord())).toMatchObject({ state: 'IMPORTED', lastCheck: null });
    expect(await restore(sellRecord({ state: 'DRAFT' }))).toMatchObject({ state: 'AWAITING_CONTRACT' });
    expect(await restore(sellRecord({ state: 'SECRET_VERIFIED' }))).toMatchObject({ state: 'SECRET_VERIFIED', lastCheck: null });
  });

  it('never replaces an exchange without permission', async () => {
    const { exchanges } = await readyDevice();
    const content = draft();
    await exchanges.save(content.exchange.id, content.exchange, content.private);
    await expect(exchanges.restore(content, false)).rejects.toThrow('already exists');
    expect(exchanges.get(content.exchange.id)?.state).toBe('DRAFT');
    await exchanges.restore(content, true);
    expect(exchanges.list().exchanges).toHaveLength(1);
  });

  it('is made with the current password only', async () => {
    const { vault, exchanges } = await readyDevice();
    const { exchange, private: secrets } = draft();
    await exchanges.save(exchange.id, exchange, secrets);
    expect(await exchanges.exportBackup(exchange.id, OTHER)).toBeNull();
    await vault.changePassword(PASSWORD, OTHER);
    expect(await exchanges.exportBackup(exchange.id, PASSWORD)).toBeNull();
    expect((await exchanges.openBackup((await exchanges.exportBackup(exchange.id, OTHER))!, OTHER)).ok).toBe(true);
  });

  it('still opens a backup made by the first version', async () => {
    const opened = await (await device()).exchanges.openBackup(fixture.text, fixture.password);
    expect(opened).toMatchObject({ ok: true, content: { exchange: { state: 'SECRET_VERIFIED' }, private: { secret: '42'.repeat(32) } } });
  });

  it('rejects changed ciphertext', async () => {
    const { exchanges } = await readyDevice();
    const { exchange, private: secrets } = draft();
    await exchanges.save(exchange.id, exchange, secrets);
    const parsed = parseBackup((await exchanges.exportBackup(exchange.id, PASSWORD))!);
    if (!parsed.ok) throw new Error();
    parsed.value.ciphertext[5] ^= 1;
    expect(await exchanges.openBackup(encodeBackup(parsed.value), PASSWORD)).toEqual({ ok: false, error: 'WRONG_PASSWORD' });
  });

  describe('with the right password but bad content', () => {
    let key: CryptoKey;
    const salt = new Uint8Array(16);
    beforeAll(async () => {
      key = await derivePasswordKey(PASSWORD, salt, 600_000);
    });
    let exchanges: Exchanges;
    beforeAll(async () => {
      ({ exchanges } = await device());
    });
    let content: BackupContent;
    beforeEach(() => {
      content = draft();
    });
    const attempt = async (value: unknown) => {
      const sealed = await seal(key, new TextEncoder().encode(JSON.stringify(value)));
      const result = await exchanges.openBackup(encodeBackup({ salt, iterations: 600_000, ...sealed }), PASSWORD);
      return result.ok ? 'OK' : result.error;
    };
    const change = (exchange: object, secrets: object = {}) => ({
      exchange: { ...content.exchange, ...exchange },
      private: { ...content.private, ...secrets },
    });

    it('accepts the unchanged one', async () => expect(await attempt(change({}))).toBe('OK'));

    it.each<[string, () => unknown, string]>([
      ['nothing', () => null, 'INVALID'],
      ['a missing part', () => ({ exchange: content.exchange }), 'INVALID'],
      ['a newer exchange', () => change({ schemaVersion: 2 }), 'UNKNOWN_VERSION'],
      ['a newer private part', () => change({}, { schemaVersion: 2 }), 'UNKNOWN_VERSION'],
      ['mainnet', () => change({ network: 'mainnet' }), 'NETWORK_DISABLED'],
      ['simnet', () => change({ network: 'simnet' }), 'NETWORK_DISABLED'],
      ["the other role's state", () => change({ state: 'READY' }), 'INVALID'],
      ['an inherited state name', () => change({ state: 'toString' }), 'INVALID'],
      ['an ID that could be another storage key', () => change({ id: '../kox_vault' }), 'INVALID'],
      ['an unknown field', () => change({ x: 1 }), 'INVALID'],
      ['another private key', () => change({}, { privateKey: vector.key(3) }), 'INVALID'],
      ['an impossible private key', () => change({}, { privateKey: '00'.repeat(32) }), 'INVALID'],
      ['another secret', () => change({}, { secret: '43'.repeat(32) }), 'INVALID'],
      ['no secret', () => change({}, { secret: null }), 'INVALID'],
      ['other words', () => change({}, { secretPhrase: kaspa.Mnemonic.random(24).phrase }), 'INVALID'],
      ['no terms', () => change({ terms: null }), 'INVALID'],
      ["terms with someone else's refund key", () => change({ terms: { ...content.exchange.terms, refundPubKey: vector.terms.recipientPubKey } }), 'INVALID'],
      ['a malformed destination', () => change({ destination: 'kaspatest:x' }), 'INVALID'],
    ])('rejects %s', async (_name, value, error) => expect(await attempt(value())).toBe(error));
  });
});
