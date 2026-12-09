import { readFileSync } from 'node:fs';
import { buildSignedSpend, type SpendRequest } from '@/core/htlc';
import type { Database } from '@/services/database';
import { Exchanges } from '@/services/exchanges';
import { StorageService } from '@/services/storage';
import { Vault } from '@/services/vault';
import { validateSignedTransaction } from '@/core/validate';
import { initSync as initEngine, TxScriptEngine } from '@/wasm/engine/kaspa_txscript_engine.js';
import * as kaspa from '@/wasm/kaspa/kaspa.js';
import * as vector from '@/core/testVector';
import type { BuyRecord, ExchangeRecord, PrivateRecord, SellRecord, ValidateTransaction } from '@/core/types';

const wasm = (name: string) => new URL(`../src/wasm/${name}`, import.meta.url);

export function initSdk(): void {
  kaspa.initSync({ module: readFileSync(wasm('kaspa/kaspa_bg.wasm')) });
}

/** The real engine, as the app uses it. */
export function loadEngine(): ValidateTransaction {
  initEngine({ module: readFileSync(wasm('engine/kaspa_txscript_engine_bg.wasm')) });
  return (safeJson) => validateSignedTransaction(safeJson, TxScriptEngine);
}

const DAY = 86_400_000;
export const NOW = Number(vector.terms.expiryMs) - 5 * DAY;

const base = {
  schemaVersion: 1,
  id: '00000000-0000-4000-8000-000000000000',
  network: vector.NETWORK,
  createdAtMs: NOW - DAY,
  description: 'Bicycle',
  agreedAmountSompi: '10000000000',
  backupConfirmed: true,
  terms: { ...vector.terms, expiryMs: vector.terms.expiryMs.toString() },
  contractUtxo: { transactionId: '11'.repeat(32), index: 0, amountSompi: '10000000000', blockDaaScore: '1000' },
  lastCheck: {
    nodeUrl: 'ws://node',
    deviceTimeMs: NOW,
    pastMedianTimeMs: String(NOW - 135_000),
    virtualDaaScore: '7000',
  },
  destination: vector.DESTINATION,
  submittedTxId: null,
} as const;

export const buyRecord = (changes: Partial<BuyRecord> = {}): BuyRecord => ({
  ...base,
  role: 'buy',
  state: 'FUNDED',
  temporaryPubKey: vector.terms.refundPubKey,
  ...changes,
});
export const sellRecord = (changes: Partial<SellRecord> = {}): SellRecord => ({
  ...base,
  role: 'sell',
  state: 'READY',
  temporaryPubKey: vector.terms.recipientPubKey,
  ...changes,
});

/** A spend that the app itself would never build, signed correctly for its content. `branch` follows the signature. */
export function unusualSpend(
  request: Omit<SpendRequest, 'feeSompi'>,
  change: { branch?: string; lockTime?: bigint; sequence?: bigint },
): kaspa.Transaction {
  const tx = buildSignedSpend({ ...request, feeSompi: 400_000n });
  if (change.lockTime !== undefined) tx.lockTime = change.lockTime;
  let inputs = tx.inputs;
  if (change.sequence !== undefined) inputs[0].sequence = change.sequence;
  inputs[0].signatureScript = '';
  tx.inputs = inputs;
  const signature = kaspa.createInputSignature(tx, 0, new kaspa.PrivateKey(request.privateKey), kaspa.SighashType.All);
  const branch = change.branch ?? (request.path.kind === 'redeem' ? `20${request.path.secret}51` : '00');
  inputs = tx.inputs;
  inputs[0].signatureScript = kaspa.payToScriptHashSignatureScript(request.redeemScript, signature + branch);
  tx.inputs = inputs;
  tx.finalize();
  return tx;
}

export class MemoryDatabase implements Database {
  data = new Map<string, string>();
  mode: 'ok' | 'fails' | 'drops' = 'ok';
  load = () => Promise.resolve(new Map(this.data));
  write = (changes: ReadonlyMap<string, string | null>) => {
    if (this.mode === 'fails') return Promise.reject(new DOMException('full', 'QuotaExceededError'));
    if (this.mode === 'ok') {
      for (const [key, value] of changes) {
        if (value === null) this.data.delete(key);
        else this.data.set(key, value);
      }
    }
    return Promise.resolve();
  };
}

/** The backup that another device would export, to bring an exchange in any state into the app. */
export async function makeBackup(record: ExchangeRecord, secrets: PrivateRecord, password: string): Promise<string> {
  const storage = new StorageService(new MemoryDatabase());
  const vault = new Vault(storage);
  await vault.create(password);
  const exchanges = new Exchanges(storage, vault, [record.network]);
  await exchanges.save(record.id, record, secrets);
  return (await exchanges.exportBackup(record.id, password))!;
}
