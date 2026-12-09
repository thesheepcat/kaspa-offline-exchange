import { isAmountAllowed } from './amount';
import { MAX_DESCRIPTION_LENGTH, MAX_IMPORT_EXPIRY_MS } from './constants';
import { decodeEnvelope, encodeEnvelope, failed, hasExactKeys, HEX32, parseDecimal, type Parsed } from './encoding';
import { buildRedeemScript, contractAddress, type HtlcTerms, type NetworkId } from './htlc';
import type { SellRecord, StoredTerms } from './types';

const TAG = 'KOX1';

/** Section 5.2. It has no redeem script on purpose: B's app always rebuilds the script from the terms. */
export interface ContractPayload extends StoredTerms {
  v: 1;
  template: 'htlc-v1';
  network: NetworkId; // simnet: test builds only
  description: string;
  amountSompi: string;
  contractAddress: string;
  outpoint: { transactionId: string; index: number };
}

const KEYS = [
  'v',
  'template',
  'network',
  'description',
  'amountSompi',
  'secretHash',
  'recipientPubKey',
  'refundPubKey',
  'expiryMs',
  'contractAddress',
  'outpoint',
] as const;

export const toHtlcTerms = (terms: StoredTerms): HtlcTerms => ({
  secretHash: terms.secretHash,
  recipientPubKey: terms.recipientPubKey,
  refundPubKey: terms.refundPubKey,
  expiryMs: BigInt(terms.expiryMs),
});

/** Copies the known fields one by one, so nothing private can get into the text by accident. */
export function encodeContract(p: ContractPayload): string {
  const payload: ContractPayload = {
    v: 1,
    template: 'htlc-v1',
    network: p.network,
    description: p.description,
    amountSompi: p.amountSompi,
    secretHash: p.secretHash,
    recipientPubKey: p.recipientPubKey,
    refundPubKey: p.refundPubKey,
    expiryMs: p.expiryMs,
    contractAddress: p.contractAddress,
    outpoint: { transactionId: p.outpoint.transactionId, index: p.outpoint.index },
  };
  if (!isPayload(payload, true)) throw new Error('Invalid contract data');
  return encodeEnvelope(TAG, payload);
}

const isHex32 = (value: unknown) => typeof value === 'string' && HEX32.test(value);

function isPayload(p: unknown, allowSimnet: boolean): p is ContractPayload {
  if (!hasExactKeys(p, KEYS) || !hasExactKeys(p.outpoint, ['transactionId', 'index'])) return false;
  const amount = parseDecimal(p.amountSompi);
  const expiry = parseDecimal(p.expiryMs);
  const index = p.outpoint.index;
  return (
    p.v === 1 &&
    p.template === 'htlc-v1' &&
    (p.network === 'mainnet' || p.network === 'testnet-10' || (allowSimnet && p.network === 'simnet')) &&
    typeof p.description === 'string' &&
    [...p.description].length <= MAX_DESCRIPTION_LENGTH &&
    amount !== null &&
    isAmountAllowed(amount) &&
    isHex32(p.secretHash) &&
    isHex32(p.recipientPubKey) &&
    isHex32(p.refundPubKey) &&
    expiry !== null &&
    expiry >= 500_000_000_000n &&
    expiry <= BigInt(Number.MAX_SAFE_INTEGER) &&
    typeof p.contractAddress === 'string' &&
    isHex32(p.outpoint.transactionId) &&
    typeof index === 'number' &&
    Number.isInteger(index) &&
    index >= 0 &&
    index <= 0xffff_ffff
  );
}

/** Checks the format only. `checkContract()` decides whether the contract is acceptable. */
export function parseContract(text: string, allowSimnet = false): Parsed<ContractPayload> {
  const decoded = decodeEnvelope(TAG, text);
  if (!decoded.ok) return decoded;
  const payload: unknown = decoded.value;
  if (isPayload(payload, allowSimnet)) return { ok: true, value: payload };
  const { v, template } = decoded.value;
  const unknown = (typeof v === 'number' && v !== 1) || (typeof template === 'string' && template !== 'htlc-v1');
  return failed(unknown ? 'UNKNOWN_VERSION' : 'INVALID');
}

export type ContractProblem =
  | 'WRONG_NETWORK'
  | 'WRONG_RECIPIENT'
  | 'ADDRESS_MISMATCH'
  | 'EXPIRED'
  | 'EXPIRY_TOO_FAR'
  | 'AMOUNT_TOO_LOW';

/** The offline checks of section 8.2. Only `AMOUNT_TOO_LOW` may be accepted, and only explicitly by B. */
export function checkContract(
  payload: ContractPayload,
  exchange: Pick<SellRecord, 'network' | 'temporaryPubKey' | 'agreedAmountSompi'>,
  nowMs: number,
): ContractProblem[] {
  const problems: ContractProblem[] = [];
  if (payload.network !== exchange.network) problems.push('WRONG_NETWORK');
  if (payload.recipientPubKey !== exchange.temporaryPubKey) problems.push('WRONG_RECIPIENT');
  const derived = contractAddress(buildRedeemScript(toHtlcTerms(payload)), payload.network);
  if (derived !== payload.contractAddress) problems.push('ADDRESS_MISMATCH');
  const timeLeft = Number(payload.expiryMs) - nowMs;
  if (!(timeLeft > 0)) problems.push('EXPIRED');
  if (timeLeft > MAX_IMPORT_EXPIRY_MS) problems.push('EXPIRY_TOO_FAR');
  if (BigInt(payload.amountSompi) < BigInt(exchange.agreedAmountSompi)) problems.push('AMOUNT_TOO_LOW');
  return problems;
}
