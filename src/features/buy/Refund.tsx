import { useState } from 'react';
import { kas } from '@/components/format';
import { useAction, useCheckResult } from '@/components/hooks';
import { Button, LongText, Notice, Section } from '@/components/ui';
import { isSameOutpoint, type ChainUtxo } from '@/core/funding';
import { afterBuyAction, isExpired, type BuyAction } from '@/core/states';
import type { BuyRecord } from '@/core/types';
import { describeSpendError, SentTransaction, SpendForm, SpendResult, Unclear } from '@/features/exchange/Spend';
import { monitor, refunds } from '@/services/app';
import type { SendResult } from '@/services/spends';
import { strings } from '@/strings';
import { modifyBuy } from './modifyBuy';

const t = strings.buy.refund;

/** REFUND_AVAILABLE and REFUND_SUBMITTED, section 8.7. */
export function Refund({ record }: { record: BuyRecord }) {
  const { id, submittedTxId } = record;
  const { notice } = useCheckResult(id);
  const [outcome, setOutcome] = useState<SendResult | null>(null);
  const { busy, error, run } = useAction(describeSpendError);
  const resend = () =>
    run(async () => {
      setOutcome(await refunds.sendStored(id));
      await monitor.check(id);
    });
  const finish = (action: BuyAction) => () => modifyBuy(id, (current) => ({ ...current, state: afterBuyAction(current.state, action) }));
  if (notice === 'SPENT_UNCLEAR') {
    return (
      <Section title={t.title}>
        <Unclear record={record} arrived={[t.unclearRefunded, finish('confirmRefunded')]} missing={[t.unclearRedeemed, finish('confirmRedeemed')]} />
      </Section>
    );
  }
  const available = record.state === 'REFUND_AVAILABLE';
  return (
    <Section title={t.title}>
      <p>{available ? t.intro : t.submitted}</p>
      {outcome && (outcome.result !== 'SENT' || available) && <SpendResult outcome={outcome} />}
      {submittedTxId && <SentTransaction id={submittedTxId} />}
      {available && submittedTxId && (
        <>
          <Notice kind="warning">{strings.spend.notConfirmed}</Notice>
          {error && <Notice kind="error">{error}</Notice>}
          <Button disabled={busy} onClick={resend}>
            {busy ? strings.working : strings.spend.resend}
          </Button>
        </>
      )}
      {available && (
        <SpendForm
          record={record}
          addressLabel={t.address}
          sendLabel={t.send}
          // The record does not say whether the secret was revealed before the expiry, so always ask.
          question={[t.received, t.notReceived]}
          getQuote={(address) => refunds.quote(id, address)}
          send={(quote) => refunds.send(id, quote)}
          onSent={setOutcome}
        />
      )}
    </Section>
  );
}

function ExtraPayment({ record, utxo, expired }: { record: BuyRecord; utxo: ChainUtxo; expired: boolean }) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<SendResult | null>(null);
  return (
    <li className="space-y-2">
      <p className="font-semibold">{kas(utxo.amount)}</p>
      <LongText text={utxo.transactionId} />
      {outcome && <SpendResult outcome={outcome} />}
      {expired && !open && (
        <Button kind="secondary" onClick={() => setOpen(true)}>
          {t.title}
        </Button>
      )}
      {open && (
        <SpendForm
          record={record}
          addressLabel={t.address}
          sendLabel={t.send}
          getQuote={(address) => refunds.quote(record.id, address, utxo)}
          send={(quote) => refunds.sendExtra(record.id, quote)}
          onSent={(result) => {
            setOutcome(result);
            setOpen(false);
          }}
        />
      )}
    </li>
  );
}

/** Payments to the same address that are not the contract's. Each needs its own refund. */
export function ExtraPayments({ record }: { record: BuyRecord }) {
  const { view } = useCheckResult(record.id);
  const own = record.contractUtxo;
  // Without an accepted payment, the pages for the payment and the refund deal with all of them.
  if (!view || !own) return null;
  const extras = view.contractUtxos.filter((utxo) => !isSameOutpoint(utxo, own));
  if (extras.length === 0) return null;
  const expired = isExpired(record.terms!.expiryMs, view.check);
  return (
    <Section title={strings.buy.extraTitle}>
      <Notice kind="warning">{strings.buy.extraWarning}</Notice>
      <ul className="space-y-4">
        {extras.map((utxo) => (
          <ExtraPayment key={`${utxo.transactionId}:${utxo.index}`} record={record} utxo={utxo} expired={expired} />
        ))}
      </ul>
    </Section>
  );
}
