import type { EngineReport } from '@/core/types';
import { validateSignedTransaction } from '@/core/validate';
import initEngine, { bindingVersion, engineVersion, TxScriptEngine } from '@/wasm/engine/kaspa_txscript_engine.js';
import initKaspa, { version } from '@/wasm/kaspa/kaspa.js';

export type ModuleStatus = { ok: boolean; detail: string };
export interface WasmStatus {
  kaspa: ModuleStatus;
  engine: ModuleStatus;
}

let engineLoaded = false;
let loading: Promise<WasmStatus> | null = null;

async function load(init: () => Promise<string>): Promise<ModuleStatus> {
  try {
    return { ok: true, detail: await init() };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : String(error) };
  }
}

/** Loads both modules once, from local files. Exchange actions need both to be ok. */
export function loadWasm(): Promise<WasmStatus> {
  loading ??= Promise.all([
    load(async () => {
      await initKaspa();
      return `v${version()}`;
    }),
    load(async () => {
      await initEngine();
      engineLoaded = true;
      return `v${bindingVersion()}, kaspa-txscript ${engineVersion()}`;
    }),
  ]).then(([kaspa, engine]) => ({ kaspa, engine }));
  return loading;
}

export const isEngineLoaded = (): boolean => engineLoaded;

/** Throws when the engine is not loaded, so a missing engine can never count as a valid result. */
export function validateTransaction(safeJson: string): EngineReport {
  if (!engineLoaded) throw new Error('The verification engine is not loaded');
  return validateSignedTransaction(safeJson, TxScriptEngine);
}
