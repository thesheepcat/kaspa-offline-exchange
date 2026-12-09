import { parseDestination } from '@/core/addresses';
import { exchangeAddress } from '@/core/buy';
import { toHtlcTerms } from '@/core/contractText';
import { chooseFee, feeNeedsConfirmation } from '@/core/fees';
import { isSameOutpoint, toStoredUtxo, type ChainUtxo } from '@/core/funding';
import { buildRedeemScript, minimumFee, type SpendPath, type SpendRequest } from '@/core/htlc';
import { buildValidatedSpend, isSpendOf } from '@/core/meeting';
import { classifyNodeError, countsAsSubmitted, type NodeErrorKind } from '@/core/nodeErrors';
import { temporaryAddress } from '@/core/sell';
import { afterBuyAction, afterSellAction, isExpired, type ChainView } from '@/core/states';
import type { ExchangeRecord, PrivateRecord, ValidateTransaction } from '@/core/types';
import * as kaspa from '@/wasm/kaspa/kaspa.js';
import type { Exchanges } from './exchanges';
import type { KaspaNode } from './kaspaRpc';

/** Below 0.01 KAS, the fee would take most of it. Only extra payments can be this small. */
const MIN_SPEND_SOMPI = 1_000_000n;

export class SpendError extends Error {
  constructor(readonly reason: 'TOO_EARLY' | 'GONE' | 'ADDRESS' | 'TOO_SMALL') {
    super(reason);
  }
}

export interface SpendQuote {
  utxo: ChainUtxo;
  destination: string;
  feeSompi: bigint;
  netSompi: bigint;
  needsConfirmation: boolean;
}

/** `SENT`, or why the node refused. `UNKNOWN` includes timeouts: the transaction may still have arrived. */
export type SendResult = { result: 'SENT' } | { result: Exclude<NodeErrorKind, 'ALREADY_IN_MEMPOOL' | 'ALREADY_ACCEPTED'>; detail: string };

/** What refunds and redeems have in common. Every transaction passes the engine and is stored before it is sent. */
abstract class Spends {
  constructor(
    protected readonly exchanges: Exchanges,
    protected readonly node: KaspaNode,
    protected readonly validate: ValidateTransaction,
  ) {}

  protected abstract readonly role: ExchangeRecord['role'];
  /** Throws if the spend is not possible yet. */
  protected abstract checkView(record: ExchangeRecord, view: ChainView): void;
  protected abstract path(record: ExchangeRecord, secrets: PrivateRecord): SpendPath;
  /** The record with the state after sending. Throws if sending is not allowed now. */
  protected abstract submitted(record: ExchangeRecord): ExchangeRecord;
  /** The record with the state after the node refused. */
  protected abstract refused(record: ExchangeRecord): ExchangeRecord;

  protected get(id: string): ExchangeRecord {
    const record = this.exchanges.get(id);
    if (record?.role !== this.role || !record.terms) throw new Error('Wrong exchange');
    return record;
  }

  /** A new look at the chain. */
  protected async findUtxo(record: ExchangeRecord, wanted: Pick<ChainUtxo, 'transactionId' | 'index'> | null): Promise<ChainUtxo> {
    const view = await this.node.readView(record);
    this.checkView(record, view);
    // Without an accepted payment, take the largest: a tiny one sent by a stranger must not stand in its way.
    const largest = () => view.contractUtxos.reduce<ChainUtxo | null>((best, utxo) => (best && best.amount >= utxo.amount ? best : utxo), null);
    const utxo = wanted ? view.contractUtxos.find((candidate) => isSameOutpoint(candidate, wanted)) : largest();
    if (!utxo) throw new SpendError('GONE');
    return utxo;
  }

  protected request(record: ExchangeRecord, secrets: PrivateRecord, utxo: ChainUtxo, destination: string): Omit<SpendRequest, 'feeSompi'> {
    return {
      network: record.network,
      redeemScript: buildRedeemScript(toHtlcTerms(record.terms!)),
      utxo,
      destination,
      privateKey: secrets.privateKey,
      path: this.path(record, secrets),
    };
  }

  /** The spend of the contract's UTXO, or of `extra`, another payment to the same address. */
  async quote(id: string, address: string, extra: ChainUtxo | null = null): Promise<SpendQuote> {
    const record = this.get(id);
    const destination = parseDestination(address, record.network, [exchangeAddress(record), temporaryAddress(record)]);
    if (!destination) throw new SpendError('ADDRESS');
    const utxo = await this.findUtxo(record, extra ?? record.contractUtxo);
    if (utxo.amount <= MIN_SPEND_SOMPI) throw new SpendError('TOO_SMALL');
    const minimum = minimumFee(this.request(record, await this.exchanges.getPrivate(id), utxo, destination));
    const feeSompi = chooseFee(minimum, await this.node.feeRate(record.network));
    if (feeSompi >= utxo.amount) throw new SpendError('TOO_SMALL');
    return { utxo, destination, feeSompi, netSompi: utxo.amount - feeSompi, needsConfirmation: feeNeedsConfirmation(feeSompi) };
  }

  /** Builds, validates, stores and sends a new transaction for the contract's UTXO. */
  async send(id: string, quote: SpendQuote): Promise<SendResult> {
    const before = this.get(id);
    const utxo = await this.findUtxo(before, quote.utxo);
    const secrets = await this.exchanges.getPrivate(id);
    const spend = buildValidatedSpend({ ...this.request(before, secrets, utxo, quote.destination), feeSompi: quote.feeSompi }, this.validate);
    await this.exchanges.save(
      id,
      (current) => ({
        ...this.submitted(current),
        contractUtxo: toStoredUtxo(utxo),
        destination: quote.destination,
        submittedTxId: spend.transactionId,
      }),
      { ...secrets, signedTx: spend.signedTx },
    );
    return this.submit(before, secrets, spend.signedTx, spend.transactionId);
  }

  /** Sends the stored transaction: for the first time, or again after a timeout. */
  async sendStored(id: string): Promise<SendResult> {
    const before = this.get(id);
    const secrets = await this.exchanges.getPrivate(id);
    if (!secrets.signedTx) throw new Error('Nothing to send');
    await this.findUtxo(before, before.contractUtxo);
    const { valid, transactionId } = this.validate(secrets.signedTx);
    const isKnown = transactionId !== null && transactionId === (before.submittedTxId ?? transactionId);
    if (valid !== true || !isKnown || !isSpendOf(secrets.signedTx, before)) {
      throw new Error('The stored transaction is not valid');
    }
    await this.exchanges.modify(id, (current) => ({ ...this.submitted(current), submittedTxId: transactionId }));
    return this.submit(before, secrets, secrets.signedTx, transactionId);
  }

  protected async trySubmit({ network }: ExchangeRecord, signedTx: string): Promise<SendResult> {
    try {
      await this.node.submit(network, signedTx);
      return { result: 'SENT' };
    } catch (error) {
      const kind = classifyNodeError(error);
      if (countsAsSubmitted(kind)) return { result: 'SENT' };
      return { result: kind as Exclude<NodeErrorKind, 'ALREADY_IN_MEMPOOL' | 'ALREADY_ACCEPTED'>, detail: error instanceof Error ? error.message : String(error) };
    }
  }

  private async submit(before: ExchangeRecord, secretsBefore: PrivateRecord, signedTx: string, transactionId: string): Promise<SendResult> {
    const outcome = await this.trySubmit(before, signedTx);
    if (outcome.result !== 'SENT' && outcome.result !== 'UNKNOWN') {
      // The node refused this transaction, so it cannot be the one that spends the contract. An earlier one still can:
      // go back to it completely, with its address. Without an earlier one, keep the address that the user entered.
      const { submittedTxId, contractUtxo, destination } = before;
      await this.exchanges.save(
        before.id,
        (current) => {
          if (current.submittedTxId !== transactionId) throw new Error('Another transaction was stored');
          return { ...this.refused(current), submittedTxId, contractUtxo, destination: secretsBefore.signedTx ? destination : current.destination };
        },
        secretsBefore,
      );
    }
    return outcome;
  }
}

/** Section 8.7, for A. */
export class Refunds extends Spends {
  protected readonly role = 'buy';

  /** The refund needs the network's time, not the device's. */
  protected checkView(record: ExchangeRecord, view: ChainView): void {
    if (!isExpired(record.terms!.expiryMs, view.check)) throw new SpendError('TOO_EARLY');
  }
  protected path = (record: ExchangeRecord): SpendPath => ({ kind: 'refund', expiryMs: BigInt(record.terms!.expiryMs) });
  protected submitted(record: ExchangeRecord): ExchangeRecord {
    if (record.role !== 'buy') throw new Error('Not a purchase');
    return { ...record, state: afterBuyAction(record.state, 'submitRefund') };
  }
  protected refused = (record: ExchangeRecord): ExchangeRecord =>
    record.role === 'buy' && record.state === 'REFUND_SUBMITTED' ? { ...record, state: 'REFUND_AVAILABLE' } : record;

  /**
   * Refunds one extra payment. It is not stored, because the record follows the contract's UTXO only. That is safe: the
   * payment stays visible until it is spent, and a second attempt can only send it to A again.
   */
  async sendExtra(id: string, quote: SpendQuote): Promise<SendResult> {
    const record = this.get(id);
    if (record.contractUtxo && isSameOutpoint(record.contractUtxo, quote.utxo)) throw new Error('Not an extra payment');
    const utxo = await this.findUtxo(record, quote.utxo);
    const request = this.request(record, await this.exchanges.getPrivate(id), utxo, quote.destination);
    return this.trySubmit(record, buildValidatedSpend({ ...request, feeSompi: quote.feeSompi }, this.validate).signedTx);
  }
}

export interface StoredRedeem {
  destination: string;
  feeSompi: bigint;
  netSompi: bigint;
}

/** Section 8.6, for B. Allowed after the expiry too, as long as the coins are there. */
export class Redeems extends Spends {
  protected readonly role = 'sell';
  protected checkView = (): void => undefined;
  protected path(_record: ExchangeRecord, { secret }: PrivateRecord): SpendPath {
    if (!secret) throw new Error('The secret is missing');
    return { kind: 'redeem', secret };
  }
  protected submitted(record: ExchangeRecord): ExchangeRecord {
    if (record.role !== 'sell') throw new Error('Not a sale');
    return { ...record, state: afterSellAction(record.state, 'submitRedeem') };
  }
  protected refused = (record: ExchangeRecord): ExchangeRecord =>
    record.role === 'sell' && record.state === 'REDEEM_SUBMITTED' ? { ...record, state: 'SECRET_VERIFIED' } : record;

  /** What the stored transaction pays, to show before it is sent. */
  async stored(id: string): Promise<StoredRedeem> {
    const { destination, contractUtxo } = this.get(id);
    const { signedTx } = await this.exchanges.getPrivate(id);
    if (!signedTx || !destination || !contractUtxo) throw new Error('Nothing to send');
    const netSompi = kaspa.Transaction.deserializeFromSafeJSON(signedTx).outputs[0].value;
    return { destination, netSompi, feeSompi: BigInt(contractUtxo.amountSompi) - netSompi };
  }
}
