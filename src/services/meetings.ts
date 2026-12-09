import { toHtlcTerms } from '@/core/contractText';
import { estimateRedeemFee } from '@/core/fees';
import { buildRedeemScript } from '@/core/htlc';
import { checkSecretOffline, checkTime, type MeetingFailure } from '@/core/meeting';
import { readSecret } from '@/core/secret';
import { engineSelfTest } from '@/core/selfTest';
import { afterSellAction } from '@/core/states';
import type { PrivateRecord, SellRecord, ValidateTransaction } from '@/core/types';
import type { Exchanges } from './exchanges';

export type MeetingReason = MeetingFailure | 'ENGINE' | 'NOT_SAVED' | 'CLOCK' | 'TOO_LATE';
export type MeetingResult =
  | { color: 'green' | 'amber' }
  /** `saved`: the secret is correct and stored, so B can still try to collect the coins. */
  | { color: 'red'; reason: MeetingReason; saved: boolean; detail?: string };

const red = (reason: MeetingReason, saved = false, detail?: string): MeetingResult => ({ color: 'red', reason, saved, detail });

/** Section 8.4: B checks the secret. Nothing here uses the network. */
export class Meetings {
  private engineWorks = false;

  constructor(
    private readonly exchanges: Exchanges,
    private readonly validate: ValidateTransaction,
    private readonly now: () => number = Date.now,
  ) {}

  /** The self-test of section 8.3. A failure is never remembered as a success. */
  isEngineWorking(): boolean {
    if (this.engineWorks) return true;
    try {
      engineSelfTest(this.validate);
      this.engineWorks = true;
    } catch {
      return false;
    }
    return true;
  }

  /** Never rejects: whatever goes wrong is red. `input` is null to check the stored secret again. */
  async verify(id: string, input: string | null): Promise<MeetingResult> {
    try {
      return await this.run(id, input);
    } catch {
      return red('VERIFICATION_FAILED');
    }
  }

  private async run(id: string, input: string | null): Promise<MeetingResult> {
    const record = this.exchanges.get(id);
    if (record?.role !== 'sell' || !record.terms || !record.contractUtxo) return red('NOT_READY');
    const secrets = await this.exchanges.getPrivate(id);
    const text = input ?? secrets.secret;
    if (text === null) return red('NOT_READY');

    const entered = readSecret(text, record.terms.secretHash);
    if (!entered.ok) return red(entered.error);
    // Keep a correct secret before anything else can fail. The buyer may not be there to show it again.
    const withSecret: PrivateRecord = { ...secrets, secret: entered.secret };
    if (secrets.secret === null && !(await this.store(id, (current) => current, withSecret))) return red('NOT_SAVED');

    if (!this.isEngineWorking()) return red('ENGINE', true);
    const result = checkSecretOffline(record, secrets.privateKey, entered.secret, this.fee(record, secrets), this.validate, this.now);
    if (!result.ok) return red(result.reason, true, result.detail);

    // A transaction that is already stored may have been sent, so it is not replaced here.
    if (record.state === 'READY' || secrets.signedTx === null) {
      const verified = (current: SellRecord): SellRecord => {
        if (current.destination !== record.destination) throw new Error('The payout address changed');
        // The earlier backup does not contain the secret.
        return { ...current, state: afterSellAction(current.state, 'verifySecret'), backupConfirmed: false };
      };
      if (!(await this.store(id, verified, { ...withSecret, signedTx: result.spend.signedTx }))) return red('NOT_SAVED', true);
    }

    // An online check may have ended in the meantime. Only what is stored now counts.
    const stored = this.exchanges.get(id);
    if (stored?.role !== 'sell' || stored.state !== 'SECRET_VERIFIED' || !stored.lastCheck) return red('NOT_READY', true);
    const time = checkTime(record.terms.expiryMs, stored.lastCheck, this.now());
    return time.color === 'red' ? red(time.reason, true) : { color: time.color };
  }

  /** `save()` reads everything back before it returns. */
  private async store(id: string, next: (current: SellRecord) => SellRecord, secrets: PrivateRecord): Promise<boolean> {
    try {
      await this.exchanges.save(
        id,
        (current) => {
          if (current.role !== 'sell') throw new Error('Not a sale');
          return next(current);
        },
        secrets,
      );
      return true;
    } catch {
      return false;
    }
  }

  private fee({ network, terms, contractUtxo: utxo, destination }: SellRecord, { privateKey }: PrivateRecord): bigint {
    if (!terms || !utxo || !destination) return 0n; // not ready, which the caller finds out next
    return estimateRedeemFee(
      {
        network,
        redeemScript: buildRedeemScript(toHtlcTerms(terms)),
        utxo: { ...utxo, amount: BigInt(utxo.amountSompi), blockDaaScore: BigInt(utxo.blockDaaScore) },
        destination,
        privateKey,
      },
      null,
    );
  }
}
