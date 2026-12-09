import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { recipientKeyFromAddress } from './addresses';
import { isAmountAllowed, parseKas } from './amount';
import { AMBER_MIN_TIME_LEFT_MS, DAY_MS, MAX_DESCRIPTION_LENGTH, MAX_EXPIRY_DAYS, MAX_IMPORT_EXPIRY_MS, MIN_EXPIRY_DAYS, PAST_MEDIAN_TIME_LAG_MS } from './constants';
import { toHtlcTerms, type ContractPayload } from './contractText';
import { buildRedeemScript, contractAddress, minimumFee, type NetworkId } from './htlc';
import { chooseFee } from './fees';
import { isClockCorrect } from './meeting';
import { createSecret } from './secret';
import type { BuyRecord, ExchangeRecord, PrivateRecord } from './types';

export interface BuyForm {
  sellerAddress: string;
  amount: string;
  expiryDays: string;
  description: string;
}
export type BuyProblem = 'ADDRESS' | 'ADDRESS_USED' | 'AMOUNT' | 'EXPIRY' | 'DESCRIPTION';

/** An exchange that never got a payment does not use up B's address. */
const isUnused = ({ state }: ExchangeRecord) => state === 'DRAFT' || state === 'CANCELLED';

/** Section 8.1. Lists what is wrong with the form. B's address is for one exchange only. */
export function checkBuyForm(form: BuyForm, network: NetworkId, existing: readonly ExchangeRecord[]): BuyProblem[] {
  const problems: BuyProblem[] = [];
  const recipient = recipientKeyFromAddress(form.sellerAddress, network);
  if (!recipient) problems.push('ADDRESS');
  else if (existing.some((e) => e.temporaryPubKey === recipient || (!isUnused(e) && e.terms?.recipientPubKey === recipient))) {
    problems.push('ADDRESS_USED');
  }
  const amount = parseKas(form.amount);
  if (amount === null || !isAmountAllowed(amount)) problems.push('AMOUNT');
  const days = /^\d{1,2}$/.test(form.expiryDays.trim()) ? Number(form.expiryDays) : 0;
  if (days < MIN_EXPIRY_DAYS || days > MAX_EXPIRY_DAYS) problems.push('EXPIRY');
  if ([...form.description.trim()].length > MAX_DESCRIPTION_LENGTH) problems.push('DESCRIPTION');
  return problems;
}

/** Creates the exchange with a new key and a new secret. The form must have passed `checkBuyForm()`. */
export function createBuy(form: BuyForm, network: NetworkId, nowMs: number): { record: BuyRecord; secrets: PrivateRecord } {
  if (checkBuyForm(form, network, []).length > 0) throw new Error('Invalid form');
  const keypair = kaspa.Keypair.random();
  const refundPubKey = recipientKeyFromAddress(keypair.toAddress(network).toString(), network);
  if (!refundPubKey) throw new Error('Cannot create the key');
  const { secret, phrase, secretHash } = createSecret();
  return {
    record: {
      schemaVersion: 1,
      id: crypto.randomUUID(),
      role: 'buy',
      network,
      state: 'DRAFT',
      createdAtMs: nowMs,
      description: form.description.trim(),
      agreedAmountSompi: parseKas(form.amount)!.toString(),
      temporaryPubKey: refundPubKey,
      backupConfirmed: false,
      terms: {
        secretHash,
        recipientPubKey: recipientKeyFromAddress(form.sellerAddress, network)!,
        refundPubKey,
        expiryMs: String(nowMs + Number(form.expiryDays) * DAY_MS),
      },
      contractUtxo: null,
      lastCheck: null,
      destination: null,
      submittedTxId: null,
    },
    secrets: { schemaVersion: 1, privateKey: keypair.privateKey, secret, secretPhrase: phrase, signedTx: null },
  };
}

export function exchangeAddress({ terms, network }: Pick<ExchangeRecord, 'terms' | 'network'>): string {
  if (!terms) throw new Error('The exchange has no contract yet');
  return contractAddress(buildRedeemScript(toHtlcTerms(terms)), network);
}

/** The text for B. Only for a confirmed payment. */
export function contractPayload(record: BuyRecord): ContractPayload {
  const { terms, contractUtxo, state } = record;
  if (!terms || !contractUtxo || (state !== 'FUNDED' && state !== 'SECRET_REVEALED')) throw new Error('The contract is not funded');
  return {
    v: 1,
    template: 'htlc-v1',
    network: record.network,
    description: record.description,
    amountSompi: contractUtxo.amountSompi,
    ...terms,
    contractAddress: exchangeAddress(record),
    outpoint: { transactionId: contractUtxo.transactionId, index: contractUtxo.index },
  };
}

/**
 * Whether A may pay now. The expiry comes from the device clock: with a wrong one, the coins could stay locked for years
 * or the contract could be useless for B. Returns null before the first online check, and when everything is fine.
 */
export function fundingProblem({ terms, lastCheck }: BuyRecord): 'CLOCK' | 'EXPIRY' | null {
  if (!terms || !lastCheck) return null;
  const timeLeft = Number(terms.expiryMs) - (Number(lastCheck.pastMedianTimeMs) + PAST_MEDIAN_TIME_LAG_MS);
  if (!(timeLeft >= AMBER_MIN_TIME_LEFT_MS && timeLeft <= MAX_IMPORT_EXPIRY_MS)) return 'EXPIRY';
  return isClockCorrect(lastCheck) ? null : 'CLOCK';
}

/** The default fee of either spend, to show before A pays. Sizes do not depend on the keys, so a throwaway key signs. */
export function expectedFee({ terms, network }: BuyRecord, amount: bigint, kind: 'redeem' | 'refund'): bigint {
  if (!terms) throw new Error('The exchange has no contract yet');
  const keypair = kaspa.Keypair.random();
  const minimum = minimumFee({
    network,
    redeemScript: buildRedeemScript(toHtlcTerms(terms)),
    utxo: { transactionId: '00'.repeat(32), index: 0, amount, blockDaaScore: 0n },
    destination: keypair.toAddress(network).toString(),
    privateKey: keypair.privateKey,
    path: kind === 'redeem' ? { kind, secret: '00'.repeat(32) } : { kind, expiryMs: BigInt(terms.expiryMs) },
  });
  return chooseFee(minimum, null);
}
