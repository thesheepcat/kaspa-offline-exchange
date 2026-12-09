import * as kaspa from '@/wasm/kaspa/kaspa.js';
import {
  AMBER_MIN_TIME_LEFT_MS,
  GREEN_MIN_TIME_LEFT_MS,
  MAX_CLOCK_DIFFERENCE_MS,
  PAST_MEDIAN_TIME_LAG_MS,
  READY_CONFIRMATIONS,
} from './constants';
import { toHtlcTerms } from './contractText';
import { isSameOutpoint } from './funding';
import { buildRedeemScript, buildSignedSpend, parseAddress, type SpendRequest } from './htlc';
import { readSecret, type SecretResult } from './secret';
import type { ExchangeRecord, OnlineCheck, SellRecord, ValidateTransaction } from './types';

/** Section 8.4: compares the device clock with the network time of an online check. */
export function isClockCorrect(check: Pick<OnlineCheck, 'deviceTimeMs' | 'pastMedianTimeMs'>): boolean {
  const networkTime = Number(check.pastMedianTimeMs) + PAST_MEDIAN_TIME_LAG_MS;
  return Math.abs(check.deviceTimeMs - networkTime) <= MAX_CLOCK_DIFFERENCE_MS;
}

export type TimeResult =
  | { color: 'green' | 'amber'; timeLeftMs: number }
  | { color: 'red'; timeLeftMs: number; reason: 'CLOCK' | 'TOO_LATE' };

export function checkTime(expiryMs: string, lastCheck: OnlineCheck, nowMs: number): TimeResult {
  const timeLeftMs = Number(expiryMs) - nowMs;
  // Written so that NaN ends in red.
  if (!(nowMs >= lastCheck.deviceTimeMs) || !isClockCorrect(lastCheck)) return { color: 'red', timeLeftMs, reason: 'CLOCK' };
  if (timeLeftMs >= GREEN_MIN_TIME_LEFT_MS) return { color: 'green', timeLeftMs };
  if (timeLeftMs >= AMBER_MIN_TIME_LEFT_MS) return { color: 'amber', timeLeftMs };
  return { color: 'red', timeLeftMs, reason: 'TOO_LATE' };
}

export interface SignedSpend {
  signedTx: string; // serializeToSafeJSON() output
  transactionId: string;
  feeSompi: bigint;
}

/** Its message is safe to show. Other exceptions may quote transaction data, so their text is never shown. */
export class VerificationError extends Error {}

/** Builds and signs a spend, and runs it through the engine. Throws unless every check passes. */
export function buildValidatedSpend(request: SpendRequest, validate: ValidateTransaction): SignedSpend {
  const tx = buildSignedSpend(request);
  const signedTx = tx.serializeToSafeJSON();
  const report = validate(signedTx);
  // Strict comparisons: anything but a clear "valid" is a failure.
  if (report.valid !== true || report.error) throw new VerificationError(`Engine: ${report.error?.code ?? 'not valid'}`);
  if (report.transactionId !== tx.id) throw new VerificationError('Engine: the transaction ID differs');
  if (report.feeSompi !== request.feeSompi) throw new VerificationError('Engine: the fee differs');
  return { signedTx, transactionId: tx.id, feeSompi: request.feeSompi };
}

/**
 * Whether a stored transaction is the agreed deal: it spends the contract rebuilt from the terms, and pays everything
 * to the recorded address. The engine cannot know this, it only runs the script that the transaction names.
 */
export function isSpendOf(signedTx: string, { terms, contractUtxo, destination, network }: ExchangeRecord): boolean {
  const address = destination && parseAddress(destination, network);
  if (!terms || !contractUtxo || !address) return false;
  const tx = JSON.parse(signedTx) as {
    inputs: { transactionId: string; index: number; utxo: { amount: string; scriptPublicKey: string } }[];
    outputs: { scriptPublicKey: string }[];
  };
  const [input] = tx.inputs;
  const script = kaspa.payToScriptHashScript(buildRedeemScript(toHtlcTerms(terms))).script;
  return (
    tx.inputs.length === 1 &&
    tx.outputs.length === 1 &&
    isSameOutpoint(input, contractUtxo) &&
    input.utxo.amount === contractUtxo.amountSompi &&
    input.utxo.scriptPublicKey === `0000${script}` &&
    tx.outputs[0].scriptPublicKey === `0000${kaspa.payToAddressScript(address).script}`
  );
}

export type MeetingFailure =
  | 'NOT_READY'
  | Extract<SecretResult, { ok: false }>['error']
  | 'VERIFICATION_FAILED';

export type MeetingCheck =
  | { ok: false; reason: MeetingFailure; detail?: string }
  | { ok: true; secret: string; spend: SignedSpend; time: TimeResult };

/**
 * Steps 1 to 5 of section 8.4, without any connection. `ok` describes the secret and `time` the clock: the screen may
 * be green only if `ok` is true, `time.color` is green, and the result was then stored and read back (step 6).
 */
export function checkSecretOffline(
  exchange: SellRecord,
  privateKey: string,
  input: string,
  feeSompi: bigint,
  validate: ValidateTransaction,
  now: () => number,
): MeetingCheck {
  const { terms, contractUtxo: utxo, lastCheck, destination, state } = exchange;
  const confirmed = state === 'READY' || state === 'SECRET_VERIFIED';
  if (!confirmed || !terms || !utxo || !lastCheck || !destination) return { ok: false, reason: 'NOT_READY' };
  if (BigInt(lastCheck.virtualDaaScore) - BigInt(utxo.blockDaaScore) < READY_CONFIRMATIONS) {
    return { ok: false, reason: 'NOT_READY' };
  }
  try {
    const result = readSecret(input, terms.secretHash);
    if (!result.ok) return { ok: false, reason: result.error };
    const spend = buildValidatedSpend(
      {
        network: exchange.network,
        redeemScript: buildRedeemScript(toHtlcTerms(terms)),
        utxo: {
          transactionId: utxo.transactionId,
          index: utxo.index,
          amount: BigInt(utxo.amountSompi),
          blockDaaScore: BigInt(utxo.blockDaaScore),
        },
        destination,
        privateKey,
        path: { kind: 'redeem', secret: result.secret },
        feeSompi,
      },
      validate,
    );
    return { ok: true, secret: result.secret, spend, time: checkTime(terms.expiryMs, lastCheck, now()) };
  } catch (error) {
    return { ok: false, reason: 'VERIFICATION_FAILED', detail: error instanceof VerificationError ? error.message : undefined };
  }
}
