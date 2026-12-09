import { isAmountAllowed } from './amount';
import type { ContractUtxo } from './htlc';
import type { StoredUtxo } from './types';

/** A UTXO as reported by a node. */
export interface ChainUtxo extends ContractUtxo {
  isCoinbase: boolean;
}

export const toStoredUtxo = (utxo: ContractUtxo): StoredUtxo => ({
  transactionId: utxo.transactionId,
  index: utxo.index,
  amountSompi: utxo.amount.toString(),
  blockDaaScore: utxo.blockDaaScore.toString(),
});

export const isSameOutpoint = (a: Pick<StoredUtxo, 'transactionId' | 'index'>, b: Pick<StoredUtxo, 'transactionId' | 'index'>) =>
  a.transactionId === b.transactionId && a.index === b.index;

export interface Funding {
  exact: ChainUtxo | null;
  /** Payments that A may accept as the new contract amount. Empty when there is an exact match. */
  acceptable: ChainUtxo[];
  /** Every payment other than the exact one. A can refund them after expiry. */
  others: ChainUtxo[];
}

/** Section 8.1. A contract uses exactly one UTXO, and B's app refuses coinbase outputs. */
export function selectFunding(utxos: readonly ChainUtxo[], agreedAmount: bigint): Funding {
  const oldestFirst = [...utxos].sort(
    (a, b) => Number(a.blockDaaScore - b.blockDaaScore) || a.transactionId.localeCompare(b.transactionId) || a.index - b.index,
  );
  const usable = oldestFirst.filter((utxo) => !utxo.isCoinbase);
  const exact = usable.find((utxo) => utxo.amount === agreedAmount) ?? null;
  return {
    exact,
    acceptable: exact ? [] : usable.filter((utxo) => isAmountAllowed(utxo.amount)),
    others: oldestFirst.filter((utxo) => utxo !== exact),
  };
}
