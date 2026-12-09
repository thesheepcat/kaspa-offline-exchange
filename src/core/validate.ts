import type { TxScriptEngine } from '@/wasm/engine/kaspa_txscript_engine.js';
import * as kaspa from '@/wasm/kaspa/kaspa.js';
import type { EngineReport } from './types';

/** The class of the engine module. It is passed in, because only the services load modules. */
export type Engine = Pick<typeof TxScriptEngine, 'fromTransactionInputWithScriptUnitsLimit'>;

/** The parts of `serializeToSafeJSON()` that are read here. */
interface SafeTransaction {
  id: string;
  version: number;
  inputs: { transactionId: string; index: number; sigOpCount: number; computeBudget: number; utxo: { amount: string; scriptPublicKey: string } }[];
  outputs: { value: string; covenant?: unknown }[];
}

const textOf = (error: unknown) => String((error as { message?: unknown } | null)?.message ?? error);

// Amounts are strings. Never convert them with Number().
function amount(text: unknown): bigint {
  if (typeof text !== 'string' || !/^\d+$/.test(text)) throw new Error('invalid amount');
  return BigInt(text);
}
const sum = (values: bigint[]) => values.reduce((a, b) => a + b, 0n);

/**
 * Checks a whole signed transaction offline. The engine runs the script of one input only, so everything around it is
 * checked here. This is the function from the documentation of kaspa-txscript-engine-wasm 0.2.0: keep every check.
 * It also returns the recomputed transaction ID. It never throws, and anything but `valid: true` means invalid.
 *
 * It does not prove that this is the agreed deal, that the UTXO exists, or that a refund is possible now.
 */
export function validateSignedTransaction(safeJson: string, engine: Engine): EngineReport {
  const fail = (code: string, message: string, inputIndex: number | null = null): EngineReport => ({
    valid: false,
    transactionId: null,
    feeSompi: null,
    error: { code, message, inputIndex },
  });
  try {
    const tx = JSON.parse(safeJson) as SafeTransaction;

    if (tx.version !== 0 && tx.version !== 1) return fail('UNSUPPORTED_VERSION', `transaction version ${String(tx.version)}`);
    if (!tx.inputs.length || !tx.outputs.length) return fail('NO_INPUTS_OR_OUTPUTS', 'needs at least one input and one output');

    // The engine ignores `id`, so recompute it with the SDK.
    const sdkTx = kaspa.Transaction.deserializeFromSafeJSON(safeJson);
    const computedId = sdkTx.finalize().toString();
    sdkTx.free();
    if (computedId !== tx.id) return fail('TX_ID_MISMATCH', `claimed ${tx.id}, computed ${computedId}`);

    const outpoints = new Set(tx.inputs.map((input) => `${input.transactionId.toLowerCase()}:${input.index}`));
    if (outpoints.size !== tx.inputs.length) return fail('DUPLICATE_INPUT', 'the same UTXO is spent twice');

    const outputs = tx.outputs.map((output) => amount(output.value));
    if (outputs.some((value) => value === 0n)) return fail('ZERO_OUTPUT', 'an output has a value of 0');
    const fee = sum(tx.inputs.map((input) => amount(input.utxo.amount))) - sum(outputs);
    if (fee < 0n) return fail('SPEND_TOO_HIGH', 'outputs exceed inputs');

    if (tx.version === 0 && tx.outputs.some((output) => output.covenant)) return fail('COVENANT_IN_V0', 'covenant output in version 0');

    for (const [index, input] of tx.inputs.entries()) {
      // Kaspa accepts unknown script versions without running the script, even with no signature.
      if (!/^0000/.test(input.utxo.scriptPublicKey)) return fail('UNKNOWN_SCRIPT_VERSION', 'scriptPublicKey version is not 0', index);

      // The same limit as the network.
      const limit = tx.version === 0 ? BigInt(input.sigOpCount) * 100_000n + 9_999n : BigInt(input.computeBudget) * 10_000n + 9_999n;

      let vm: TxScriptEngine | undefined;
      try {
        vm = engine.fromTransactionInputWithScriptUnitsLimit(safeJson, index, limit);
        vm.execute(); // throws if the script fails
      } catch (error) {
        return fail((error as { code?: string } | null)?.code ?? 'ENGINE_CRASH', textOf(error), index);
      } finally {
        vm?.free();
      }
    }
    return { valid: true, transactionId: computedId, feeSompi: fee, error: null };
  } catch (error) {
    return fail('INVALID_DATA', textOf(error));
  }
}
