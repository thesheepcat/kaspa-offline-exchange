import { useState, type FormEvent } from 'react';
import { AddressField } from '@/components/AddressField';
import { kas } from '@/components/format';
import { useAction } from '@/components/hooks';
import { Button, Checkbox, describeError, Details, LongText, Notice } from '@/components/ui';
import type { ExchangeRecord } from '@/core/types';
import { monitor } from '@/services/app';
import { NodeUnusableError } from '@/services/chain';
import { NoNodeAddressError } from '@/services/kaspaRpc';
import { SpendError, type SendResult, type SpendQuote } from '@/services/spends';
import { StorageError } from '@/services/storage';
import { strings } from '@/strings';

const t = strings.spend;

export function describeSpendError(error: unknown): string {
  if (error instanceof SpendError) return t.errors[error.reason];
  if (error instanceof StorageError) return describeError(error);
  if (error instanceof NodeUnusableError) return strings.check.failures[error.reason];
  return error instanceof NoNodeAddressError ? strings.check.failures.NO_ADDRESS : t.errors.failed;
}

export function SpendResult({ outcome }: { outcome: SendResult }) {
  return (
    <Notice kind={outcome.result === 'SENT' ? 'info' : outcome.result === 'UNKNOWN' ? 'warning' : 'error'}>
      <p>{t.results[outcome.result]}</p>
      {outcome.result !== 'SENT' && (
        <details>
          <summary className="min-h-11 py-2">{t.details}</summary>
          <p className="text-xs break-all select-text">{outcome.detail}</p>
        </details>
      )}
    </Notice>
  );
}

export const spendRows = (amount: bigint, fee: bigint): [string, string][] => [
  [t.locked, kas(amount)],
  [t.fee, kas(fee)],
  [t.net, kas(amount - fee)],
];

interface FormProps {
  record: ExchangeRecord;
  addressLabel: string;
  sendLabel: string;
  /** A question to settle before sending: the warning and the box to tick. */
  question?: readonly [warning: string, confirmation: string];
  getQuote: (address: string) => Promise<SpendQuote>;
  send: (quote: SpendQuote) => Promise<SendResult>;
  onSent: (outcome: SendResult) => void;
}

/** A new transaction: address, then fee and questions, then sending. */
export function SpendForm({ record, addressLabel, sendLabel, question, getQuote, send, onSent }: FormProps) {
  const [address, setAddress] = useState(record.destination ?? '');
  const [quote, setQuote] = useState<SpendQuote | null>(null);
  const [answered, setAnswered] = useState(false);
  const [feeAccepted, setFeeAccepted] = useState(false);
  const { busy, error, run } = useAction(describeSpendError);

  const calculate = (event: FormEvent) => {
    event.preventDefault();
    setFeeAccepted(false);
    run(async () => setQuote(await getQuote(address)));
  };
  const submit = (accepted: SpendQuote) =>
    run(async () => {
      const outcome = await send(accepted);
      setQuote(null);
      onSent(outcome);
      await monitor.check(record.id);
    });

  if (!quote) {
    return (
      <form className="space-y-3" onSubmit={calculate}>
        <AddressField label={addressLabel} value={address} onChange={setAddress} />
        <p className="text-sm">{t.addressHint}</p>
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" disabled={busy || !address.trim()}>
          {busy ? strings.working : t.calculate}
        </Button>
      </form>
    );
  }
  return (
    <div className="space-y-3">
      <p className="text-sm">{t.to}</p>
      <LongText text={quote.destination} />
      <Details rows={spendRows(quote.utxo.amount, quote.feeSompi)} />
      {question && (
        <>
          <Notice kind="warning">{question[0]}</Notice>
          <Checkbox label={question[1]} checked={answered} onChange={setAnswered} />
        </>
      )}
      {quote.needsConfirmation && <Checkbox label={t.highFee} checked={feeAccepted} onChange={setFeeAccepted} />}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button kind="secondary" disabled={busy} onClick={() => setQuote(null)}>
          {t.change}
        </Button>
        <Button disabled={busy || (!!question && !answered) || (quote.needsConfirmation && !feeAccepted)} onClick={() => submit(quote)}>
          {busy ? strings.working : sendLabel}
        </Button>
      </div>
    </div>
  );
}

export function SentTransaction({ id }: { id: string }) {
  return (
    <>
      <p className="text-sm">{t.transaction}</p>
      <LongText text={id} />
    </>
  );
}

interface UnclearProps {
  record: ExchangeRecord;
  arrived: readonly [label: string, action: () => Promise<void>];
  missing: readonly [label: string, action: () => Promise<void>];
}

/** The contract was spent after the expiry and the app cannot see by whom: the user looks in the wallet (section 7). */
export function Unclear({ record, arrived, missing }: UnclearProps) {
  const { busy, error, run } = useAction(describeError);
  return (
    <>
      <p>{t.unclear}</p>
      <LongText text={record.submittedTxId ?? ''} />
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button disabled={busy} onClick={() => run(arrived[1])}>
          {arrived[0]}
        </Button>
        <Button kind="secondary" disabled={busy} onClick={() => run(missing[1])}>
          {missing[0]}
        </Button>
      </div>
    </>
  );
}
