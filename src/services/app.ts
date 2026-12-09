import { ENABLED_NETWORKS } from '@/config';
import { readSettings, type Settings } from '@/core/settings';
import { IndexedDatabase } from './database';
import { Exchanges } from './exchanges';
import { KaspaRpcService } from './kaspaRpc';
import { Monitor } from './monitor';
import { Meetings } from './meetings';
import { Redeems, Refunds } from './spends';
import { StorageService } from './storage';
import { Vault } from './vault';
import { isEngineLoaded, validateTransaction } from './wasm';

export const storage = new StorageService(new IndexedDatabase());
export const vault = new Vault(storage);
export const exchanges = new Exchanges(storage, vault, ENABLED_NETWORKS);

export const getSettings = (): Settings => readSettings(storage.readSettings(), ENABLED_NETWORKS);
export const saveSettings = (change: Partial<Settings>): Promise<void> => storage.writeSettings({ ...getSettings(), ...change });

export const rpc = new KaspaRpcService(getSettings);
export const monitor = new Monitor(exchanges, rpc);
export const refunds = new Refunds(exchanges, rpc, validateTransaction);
export const redeems = new Redeems(exchanges, rpc, validateTransaction);
export const meetings = new Meetings(exchanges, validateTransaction);

/** Without the engine, no exchange action is offered (section 11.3). Backups and keys stay available. */
export const canTrade = (): boolean => isEngineLoaded();

/** Locks the vault and closes the connection. */
export function lockApp(): void {
  vault.lock();
  rpc.disconnect();
}
