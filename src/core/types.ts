import type { NetworkId } from './htlc';

export type Role = 'buy' | 'sell';

export type BuyState =
  | 'DRAFT'
  | 'AWAITING_FUNDS'
  | 'FUNDED'
  | 'SECRET_REVEALED'
  | 'REFUND_AVAILABLE'
  | 'REFUND_SUBMITTED'
  | 'REDEEMED'
  | 'REFUNDED'
  | 'CANCELLED';

export type SellState =
  | 'DRAFT'
  | 'AWAITING_CONTRACT'
  | 'IMPORTED'
  | 'READY'
  | 'SECRET_VERIFIED'
  | 'REDEEM_SUBMITTED'
  | 'REDEEMED'
  | 'LOST';

export interface StoredUtxo {
  transactionId: string;
  index: number;
  amountSompi: string;
  blockDaaScore: string;
}

export interface OnlineCheck {
  nodeUrl: string;
  deviceTimeMs: number;
  pastMedianTimeMs: string;
  virtualDaaScore: string;
}

export interface StoredTerms {
  secretHash: string;
  recipientPubKey: string;
  refundPubKey: string;
  expiryMs: string;
}

interface ExchangeBase {
  schemaVersion: 1;
  id: string; // crypto.randomUUID()
  network: NetworkId; // simnet: test builds only
  createdAtMs: number;
  description: string;
  agreedAmountSompi: string; // buy: amount to lock; sell: expected amount
  temporaryPubKey: string; // this user's x-only key
  backupConfirmed: boolean;
  terms: StoredTerms | null; // buy: set at creation; sell: set at import
  contractUtxo: StoredUtxo | null; // the one UTXO this contract uses
  lastCheck: OnlineCheck | null; // last successful online check
  destination: string | null; // sell: payout address; buy: refund address
  submittedTxId: string | null;
}

export type BuyRecord = ExchangeBase & { role: 'buy'; state: BuyState };
export type SellRecord = ExchangeBase & { role: 'sell'; state: SellState };
export type ExchangeRecord = BuyRecord | SellRecord;

export interface PrivateRecord {
  schemaVersion: 1;
  privateKey: string;
  secret: string | null; // buy: from creation; sell: after the meeting
  secretPhrase: string | null; // buy only
  signedTx: string | null; // serializeToSafeJSON() output
}

/** The result of `validateSignedTransaction()`. */
export interface EngineReport {
  valid: boolean;
  transactionId: string | null;
  feeSompi: bigint | null;
  error: { code: string; message: string; inputIndex: number | null } | null;
}
export type ValidateTransaction = (safeJson: string) => EngineReport;
