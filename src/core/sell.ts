import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { parseDestination, recipientKeyFromAddress } from './addresses';
import { isAmountAllowed, parseKas } from './amount';
import { MAX_DESCRIPTION_LENGTH, READY_CONFIRMATIONS } from './constants';
import { checkContract, toHtlcTerms, type ContractPayload } from './contractText';
import { estimateRedeemFee } from './fees';
import { buildRedeemScript, contractAddress, type NetworkId } from './htlc';
import { checkTime, isClockCorrect, type TimeResult } from './meeting';
import { afterSellAction } from './states';
import type { ExchangeRecord, PrivateRecord, SellRecord } from './types';

export interface SellForm {
  amount: string;
  description: string;
}
export type SellProblem = 'AMOUNT' | 'DESCRIPTION';

export function checkSellForm(form: SellForm): SellProblem[] {
  const problems: SellProblem[] = [];
  const amount = parseKas(form.amount);
  if (amount === null || !isAmountAllowed(amount)) problems.push('AMOUNT');
  if ([...form.description.trim()].length > MAX_DESCRIPTION_LENGTH) problems.push('DESCRIPTION');
  return problems;
}

/** Creates the exchange with a new temporary key. The form must have passed `checkSellForm()`. */
export function createSell(form: SellForm, network: NetworkId, nowMs: number): { record: SellRecord; secrets: PrivateRecord } {
  if (checkSellForm(form).length > 0) throw new Error('Invalid form');
  const keypair = kaspa.Keypair.random();
  const temporaryPubKey = recipientKeyFromAddress(keypair.toAddress(network).toString(), network);
  if (!temporaryPubKey) throw new Error('Cannot create the key');
  return {
    record: {
      schemaVersion: 1,
      id: crypto.randomUUID(),
      role: 'sell',
      network,
      state: 'DRAFT',
      createdAtMs: nowMs,
      description: form.description.trim(),
      agreedAmountSompi: parseKas(form.amount)!.toString(),
      temporaryPubKey,
      backupConfirmed: false,
      terms: null,
      contractUtxo: null,
      lastCheck: null,
      destination: null,
      submittedTxId: null,
    },
    secrets: { schemaVersion: 1, privateKey: keypair.privateKey, secret: null, secretPhrase: null, signedTx: null },
  };
}

export const temporaryAddress = ({ temporaryPubKey, network }: Pick<ExchangeRecord, 'temporaryPubKey' | 'network'>): string =>
  new kaspa.XOnlyPublicKey(temporaryPubKey).toAddress(network).toString();

/**
 * The record after the import. Repeats every offline check of section 8.2. The first backup does not contain the
 * contract, so `backupConfirmed` starts again.
 */
export function withContract(record: SellRecord, payload: ContractPayload, lowerAmountAccepted: boolean, nowMs: number): SellRecord {
  const problems = checkContract(payload, record, nowMs).filter((problem) => !(problem === 'AMOUNT_TOO_LOW' && lowerAmountAccepted));
  if (problems.length > 0) throw new Error(`The contract cannot be imported: ${problems.join()}`);
  const { secretHash, recipientPubKey, refundPubKey, expiryMs, outpoint } = payload;
  return {
    ...record,
    state: afterSellAction(record.state, 'importContract'),
    description: record.description || payload.description,
    terms: { secretHash, recipientPubKey, refundPubKey, expiryMs },
    // The DAA score is unknown until a node reports it. Nothing uses it before, because `lastCheck` is null until then.
    contractUtxo: { ...outpoint, amountSompi: payload.amountSompi, blockDaaScore: '0' },
    lastCheck: null,
    backupConfirmed: false,
  };
}

/** B's payout address, or null if it cannot be used. */
export const parsePayout = (text: string, record: SellRecord): string | null =>
  record.terms && parseDestination(text, record.network, [contractAddress(buildRedeemScript(toHtlcTerms(record.terms)), record.network), temporaryAddress(record)]);

export const confirmationsOf = ({ lastCheck, contractUtxo }: SellRecord): bigint | null =>
  lastCheck && contractUtxo && BigInt(lastCheck.virtualDaaScore) - BigInt(contractUtxo.blockDaaScore);

/** Whether the last online check confirmed the contract. A check that did not find it leaves `lastCheck` empty. */
export function isContractConfirmed(record: SellRecord): boolean {
  const confirmations = confirmationsOf(record);
  return confirmations !== null && confirmations >= READY_CONFIRMATIONS && isClockCorrect(record.lastCheck!);
}

/** Works offline: a contract that was already confirmed is ready as soon as the payout address is set. */
export function withPayout(record: SellRecord, text: string): SellRecord {
  const destination = parsePayout(text, record);
  if (!destination) throw new Error('Invalid payout address');
  // Later, the signed transaction already names the address: only a new transaction can change it.
  if (record.state !== 'IMPORTED' && record.state !== 'READY') throw new Error(`The address cannot change in ${record.state}`);
  return { ...record, destination, state: isContractConfirmed(record) ? 'READY' : 'IMPORTED' };
}

/** The default redeem fee, to show before the meeting. Sizes do not depend on the keys, so a throwaway key signs. */
export function expectedRedeemFee({ terms, contractUtxo, network }: SellRecord): bigint {
  if (!terms || !contractUtxo) throw new Error('The exchange has no contract yet');
  const keypair = kaspa.Keypair.random();
  return estimateRedeemFee(
    {
      network,
      redeemScript: buildRedeemScript(toHtlcTerms(terms)),
      utxo: { ...contractUtxo, amount: BigInt(contractUtxo.amountSompi), blockDaaScore: 0n },
      destination: keypair.toAddress(network).toString(),
      privateKey: keypair.privateKey,
    },
    null,
  );
}

/**
 * The time part of the result, from the record as it is now. A result stays on screen for a while, so the screen asks
 * again and again. Null means that the contract is no longer confirmed, which is red.
 */
export function timeNow(record: SellRecord, nowMs: number): TimeResult | null {
  if (record.state !== 'SECRET_VERIFIED' || !record.terms || !record.lastCheck) return null;
  return checkTime(record.terms.expiryMs, record.lastCheck, nowMs);
}
