import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { hasExactKeys, HEX32, parseDecimal } from './encoding';
import { parseAddress } from './htlc';
import { hashSecret } from './secret';
import { afterBuyAction, afterSellAction } from './states';
import type { BuyState, ExchangeRecord, PrivateRecord, SellState } from './types';

type Check = (value: unknown) => boolean;
type Shape = Record<string, Check>;

const hex32: Check = (v) => typeof v === 'string' && HEX32.test(v);
const text: Check = (v) => typeof v === 'string';
const decimal: Check = (v) => parseDecimal(v) !== null;
const natural: Check = (v) => Number.isSafeInteger(v) && (v as number) >= 0;
const nullOr = (check: Check): Check => (v) => v === null || check(v);
const shaped = (shape: Shape): Check => (v) => {
  const keys = Object.keys(shape);
  return hasExactKeys(v, keys) && keys.every((key) => shape[key](v[key]));
};

const BUY_STATES: Record<BuyState, true> = {
  DRAFT: true,
  AWAITING_FUNDS: true,
  FUNDED: true,
  SECRET_REVEALED: true,
  REFUND_AVAILABLE: true,
  REFUND_SUBMITTED: true,
  REDEEMED: true,
  REFUNDED: true,
  CANCELLED: true,
};
const SELL_STATES: Record<SellState, true> = {
  DRAFT: true,
  AWAITING_CONTRACT: true,
  IMPORTED: true,
  READY: true,
  SECRET_VERIFIED: true,
  REDEEM_SUBMITTED: true,
  REDEEMED: true,
  LOST: true,
};

const isExchangeShape = shaped({
  schemaVersion: (v) => v === 1,
  id: (v) => typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v),
  role: (v) => v === 'buy' || v === 'sell',
  network: (v) => v === 'mainnet' || v === 'testnet-10' || v === 'simnet',
  state: text,
  createdAtMs: natural,
  description: text,
  agreedAmountSompi: decimal,
  temporaryPubKey: hex32,
  backupConfirmed: (v) => typeof v === 'boolean',
  terms: nullOr(shaped({ secretHash: hex32, recipientPubKey: hex32, refundPubKey: hex32, expiryMs: decimal })),
  contractUtxo: nullOr(shaped({ transactionId: hex32, index: natural, amountSompi: decimal, blockDaaScore: decimal })),
  lastCheck: nullOr(shaped({ nodeUrl: text, deviceTimeMs: natural, pastMedianTimeMs: decimal, virtualDaaScore: decimal })),
  destination: nullOr(text),
  submittedTxId: nullOr(hex32),
});

const isPrivateShape = shaped({
  schemaVersion: (v) => v === 1,
  privateKey: hex32,
  secret: nullOr(hex32),
  secretPhrase: nullOr(text),
  signedTx: nullOr(text),
});

/** Checks the structure of a stored or imported record. */
export function isExchangeRecord(value: unknown): value is ExchangeRecord {
  if (!isExchangeShape(value)) return false;
  const { role, state } = value as ExchangeRecord;
  return Object.hasOwn(role === 'buy' ? BUY_STATES : SELL_STATES, state);
}

export const isPrivateRecord = (value: unknown): value is PrivateRecord => isPrivateShape(value);

/** Checks that keys, secret, terms and addresses of an imported backup belong together. */
export function isConsistent(exchange: ExchangeRecord, secrets: PrivateRecord): boolean {
  const { role, terms, temporaryPubKey, destination, network } = exchange;
  try {
    const publicKey = new kaspa.PrivateKey(secrets.privateKey).toPublicKey().toXOnlyPublicKey().toString();
    if (publicKey !== temporaryPubKey) return false;
  } catch {
    return false; // 32 bytes that are not a private key
  }
  if (destination !== null && parseAddress(destination, network)?.toString() !== destination) return false;
  if (terms && temporaryPubKey !== (role === 'buy' ? terms.refundPubKey : terms.recipientPubKey)) return false;
  if (secrets.secret !== null && hashSecret(secrets.secret) !== terms?.secretHash) return false;
  if (role === 'buy') {
    // Without the secret and its words, A could not complete the exchange.
    const { secret, secretPhrase: phrase } = secrets;
    if (!terms || secret === null || phrase === null) return false;
    return kaspa.Mnemonic.validate(phrase) && new kaspa.Mnemonic(phrase).entropy === secret;
  }
  return secrets.secretPhrase === null;
}

/**
 * The record as it continues on the device that restored it.
 *
 * The first backup is made in DRAFT, before the user confirms it. The restored exchange must leave DRAFT, or online
 * checks would never look for its coins. It also needs a new online check before B can be ready or see a green result.
 */
export function afterRestore(exchange: ExchangeRecord): ExchangeRecord {
  const restored = { ...exchange, backupConfirmed: true, lastCheck: null };
  if (restored.role === 'buy') {
    return restored.state === 'DRAFT' ? { ...restored, state: afterBuyAction('DRAFT', 'confirmBackup') } : restored;
  }
  if (restored.state === 'DRAFT') return { ...restored, state: afterSellAction('DRAFT', 'confirmBackup') };
  return restored.state === 'READY' ? { ...restored, state: 'IMPORTED' } : restored;
}
