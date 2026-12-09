import { MAX_FEE_WITHOUT_CONFIRMATION, MINIMUM_FEE_RATE } from './constants';
import { minimumFee, type SpendRequest } from './htlc';

const SCALE = 1_000;
const MAX_RATE = 1_000_000_000; // keeps the arithmetic exact; far beyond any fee a user could accept

/** Section 4.5. `priorityRate` is the node's estimate in sompi per gram, or null when offline. */
export function chooseFee(minimum: bigint, priorityRate: number | null): bigint {
  const standard = minimum * 2n;
  if (priorityRate === null || !(priorityRate > MINIMUM_FEE_RATE)) return standard; // also covers NaN
  const rate = BigInt(Math.ceil(Math.min(priorityRate, MAX_RATE) * SCALE));
  const divisor = BigInt(MINIMUM_FEE_RATE * SCALE);
  const scaled = (minimum * rate + divisor - 1n) / divisor;
  return scaled > standard ? scaled : standard;
}

export const feeNeedsConfirmation = (fee: bigint): boolean => fee > MAX_FEE_WITHOUT_CONFIRMATION;

/** The redeem fee before the secret is known. 32 zero bytes give a transaction of the same size. */
export function estimateRedeemFee(r: Omit<SpendRequest, 'feeSompi' | 'path'>, priorityRate: number | null): bigint {
  return chooseFee(minimumFee({ ...r, path: { kind: 'redeem', secret: '00'.repeat(32) } }), priorityRate);
}
