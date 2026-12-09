import { CONFIRMATIONS, READY_CONFIRMATIONS } from './constants';
import { isSameOutpoint, selectFunding, toStoredUtxo, type ChainUtxo } from './funding';
import { isClockCorrect } from './meeting';
import type { BuyRecord, BuyState, ExchangeRecord, OnlineCheck, SellRecord, SellState } from './types';

// ---------------------------------------------------------------------------------------------------------------------
// Steps taken by the user

const BUY_ACTIONS = {
  confirmBackup: { from: ['DRAFT'], to: 'AWAITING_FUNDS' },
  cancel: { from: ['AWAITING_FUNDS'], to: 'CANCELLED' },
  revealSecret: { from: ['FUNDED', 'SECRET_REVEALED'], to: 'SECRET_REVEALED' },
  submitRefund: { from: ['REFUND_AVAILABLE', 'REFUND_SUBMITTED'], to: 'REFUND_SUBMITTED' },
  // After SPENT_UNCLEAR, when the user has looked in their wallet:
  confirmRefunded: { from: ['REFUND_AVAILABLE', 'REFUND_SUBMITTED'], to: 'REFUNDED' },
  confirmRedeemed: { from: ['REFUND_AVAILABLE', 'REFUND_SUBMITTED'], to: 'REDEEMED' },
} as const satisfies Record<string, { from: readonly BuyState[]; to: BuyState }>;

const SELL_ACTIONS = {
  confirmBackup: { from: ['DRAFT'], to: 'AWAITING_CONTRACT' },
  importContract: { from: ['AWAITING_CONTRACT'], to: 'IMPORTED' },
  verifySecret: { from: ['READY', 'SECRET_VERIFIED'], to: 'SECRET_VERIFIED' },
  submitRedeem: { from: ['SECRET_VERIFIED', 'REDEEM_SUBMITTED'], to: 'REDEEM_SUBMITTED' },
  // After SPENT_UNCLEAR, when the user has looked in their wallet:
  confirmRedeemed: { from: ['SECRET_VERIFIED', 'REDEEM_SUBMITTED'], to: 'REDEEMED' },
  confirmLost: { from: ['SECRET_VERIFIED', 'REDEEM_SUBMITTED'], to: 'LOST' },
} as const satisfies Record<string, { from: readonly SellState[]; to: SellState }>;

export type BuyAction = keyof typeof BUY_ACTIONS;
export type SellAction = keyof typeof SELL_ACTIONS;

/** The state after a user's step. Throws if the step is not allowed in the current state. */
export function afterBuyAction(state: BuyState, action: BuyAction): BuyState {
  const { from, to } = BUY_ACTIONS[action];
  if (!(from as readonly BuyState[]).includes(state)) throw new Error(`${action} is not allowed in ${state}`);
  return to;
}

export function afterSellAction(state: SellState, action: SellAction): SellState {
  const { from, to } = SELL_ACTIONS[action];
  if (!(from as readonly SellState[]).includes(state)) throw new Error(`${action} is not allowed in ${state}`);
  return to;
}

// ---------------------------------------------------------------------------------------------------------------------
// Online checks

/**
 * What one node reported. Create it only when every request succeeded on a synced node with a UTXO index and the right
 * network. A failed request must never reach this code, because a missing UTXO here counts as spent.
 *
 * Ask for the mempool first, then the contract UTXOs, then the own output. In this order a transaction that is accepted
 * between two requests cannot look as if it had been dropped.
 */
export interface ChainView {
  check: OnlineCheck;
  /** All UTXOs of the contract address derived from the terms. */
  contractUtxos: readonly ChainUtxo[];
  /** The output that `submittedTxId` created at `destination`, if the node has it. */
  ownOutput: ChainUtxo | null;
  /** Whether the node still holds `submittedTxId` in its mempool. */
  ownTxInMempool: boolean;
}

export type Notice =
  | 'CONFIRMING' // seen, but without enough confirmations
  | 'NOT_FOUND' // the node does not have the contract UTXO, and nobody can have spent it
  | 'MISMATCH' // the outpoint exists with another amount, or is a coinbase output
  | 'CLOCK_WRONG' // the device clock must be corrected
  | 'AMOUNT_DIFFERS' // payments arrived, none with the exact amount
  | 'SPENT_UNCLEAR'; // spent, and the user must confirm the result from their wallet

export interface Update<T extends ExchangeRecord> {
  record: T;
  notice: Notice | null;
}

const confirmations = (utxo: ChainUtxo, check: OnlineCheck) => BigInt(check.virtualDaaScore) - utxo.blockDaaScore;

/** The network's rule for refunds: the past median time must be later than the expiry. */
export const isExpired = (expiryMs: string, check: OnlineCheck) => BigInt(check.pastMedianTimeMs) > BigInt(expiryMs);

export function updateBuy(previous: BuyRecord, view: ChainView): Update<BuyRecord> {
  const record: BuyRecord = { ...previous, lastCheck: view.check };
  const result = (state: BuyState, notice: Notice | null = null) => ({ record: { ...record, state }, notice });
  const { state, terms } = previous;
  if (!terms || state === 'DRAFT' || state === 'REDEEMED' || state === 'REFUNDED') return result(state);
  const expired = isExpired(terms.expiryMs, view.check);

  if (state === 'AWAITING_FUNDS' || state === 'CANCELLED') {
    if (view.contractUtxos.length === 0) {
      record.contractUtxo = null; // an unconfirmed payment can disappear in a reorganisation
      return result(expired ? 'CANCELLED' : state);
    }
    // Coins arrived, so a cancelled exchange opens again.
    const accepted = previous.contractUtxo;
    const funding =
      (accepted && view.contractUtxos.find((utxo) => isSameOutpoint(utxo, accepted))) ??
      selectFunding(view.contractUtxos, BigInt(previous.agreedAmountSompi)).exact;
    record.contractUtxo = funding ? toStoredUtxo(funding) : null;
    if (expired) return result('REFUND_AVAILABLE');
    if (!funding) return result('AWAITING_FUNDS', 'AMOUNT_DIFFERS');
    return confirmations(funding, view.check) >= CONFIRMATIONS ? result('FUNDED') : result('AWAITING_FUNDS', 'CONFIRMING');
  }

  const own = previous.contractUtxo;
  if (!own) return result(state); // only payments that A never accepted: refunded one by one
  const current = view.contractUtxos.find((utxo) => isSameOutpoint(utxo, own));
  if (current) {
    record.contractUtxo = toStoredUtxo(current);
    if (state === 'REFUND_SUBMITTED') return result(view.ownTxInMempool ? state : 'REFUND_AVAILABLE');
    return result(expired ? 'REFUND_AVAILABLE' : state);
  }
  if (previous.submittedTxId && view.ownOutput) {
    return confirmations(view.ownOutput, view.check) >= CONFIRMATIONS ? result('REFUNDED') : result('REFUND_SUBMITTED', 'CONFIRMING');
  }
  if (!previous.submittedTxId || !expired) return result('REDEEMED');
  return result(state, 'SPENT_UNCLEAR');
}

export function updateSell(previous: SellRecord, view: ChainView, hasVerifiedSecret: boolean): Update<SellRecord> {
  const record: SellRecord = { ...previous, lastCheck: view.check };
  const result = (state: SellState, notice: Notice | null = null) => ({ record: { ...record, state }, notice });
  const { state, terms, contractUtxo: own } = previous;
  if (!terms || !own || state === 'DRAFT' || state === 'AWAITING_CONTRACT' || state === 'REDEEMED') return result(state);
  const expired = isExpired(terms.expiryMs, view.check);
  const current = view.contractUtxos.find((utxo) => isSameOutpoint(utxo, own));
  // Without a last check the offline verification stays red, also for a secret that was verified before.
  const unconfirmed = (notice: Notice) => {
    record.lastCheck = null;
    return result(state === 'READY' ? 'IMPORTED' : state, notice);
  };

  if (current) {
    if (current.amount !== BigInt(own.amountSompi) || current.isCoinbase) {
      return unconfirmed('MISMATCH');
    }
    record.contractUtxo = toStoredUtxo(current);
    if (state === 'REDEEM_SUBMITTED') return result(view.ownTxInMempool ? state : 'SECRET_VERIFIED');
    // LOST was wrong if the coins are still there, for example after a node reported nonsense.
    if (state === 'SECRET_VERIFIED' || (state === 'LOST' && hasVerifiedSecret)) return result('SECRET_VERIFIED');
    if (confirmations(current, view.check) < READY_CONFIRMATIONS) return result('IMPORTED', 'CONFIRMING');
    if (!isClockCorrect(view.check)) return result('IMPORTED', 'CLOCK_WRONG');
    return result(previous.destination ? 'READY' : 'IMPORTED');
  }

  if (previous.submittedTxId && view.ownOutput) {
    return confirmations(view.ownOutput, view.check) >= CONFIRMATIONS ? result('REDEEMED') : result('REDEEM_SUBMITTED', 'CONFIRMING');
  }
  if (state === 'LOST') return result(state);
  if (previous.submittedTxId) {
    // Before expiry only B can spend, so B's own transaction did.
    return expired ? result(state, 'SPENT_UNCLEAR') : result('REDEEMED');
  }
  if (expired) return result('LOST');
  // Not expired and B sent nothing: nobody can have spent it. The contract must not count as confirmed.
  return unconfirmed('NOT_FOUND');
}
