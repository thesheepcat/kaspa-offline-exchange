import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { dateTime, timeLeft } from '@/components/format';
import { useAction, useCheckResult, useNow } from '@/components/hooks';
import { Button, buttonClass, Details, LongText, Notice, Section } from '@/components/ui';
import { afterSellAction, type SellAction } from '@/core/states';
import type { SellRecord } from '@/core/types';
import { describeSpendError, SentTransaction, SpendForm, spendRows, SpendResult, Unclear } from '@/features/exchange/Spend';
import { monitor, redeems } from '@/services/app';
import type { SendResult, StoredRedeem } from '@/services/spends';
import { strings } from '@/strings';
import { modifySell } from './modifySell';

const t = strings.sell.collect;

/** SECRET_VERIFIED and REDEEM_SUBMITTED, section 8.6. */
export function Collect({ record }: { record: SellRecord }) {
  const { id, submittedTxId, destination } = record;
  const { expiryMs } = record.terms!;
  const now = useNow();
  const { notice } = useCheckResult(id);
  const [stored, setStored] = useState<StoredRedeem | null>(null);
  const [changing, setChanging] = useState(false);
  const [outcome, setOutcome] = useState<SendResult | null>(null);
  const { busy, error, run } = useAction(describeSpendError);
  useEffect(() => {
    let active = true;
    redeems.stored(id).then(
      (value) => active && setStored(value),
      () => active && setStored(null),
    );
    return () => {
      active = false;
    };
  }, [id, submittedTxId, destination]);

  const collect = () =>
    run(async () => {
      setOutcome(await redeems.sendStored(id));
      await monitor.check(id);
    });
  const finish = (action: SellAction) => () => modifySell(id, (current) => ({ ...current, state: afterSellAction(current.state, action) }));
  if (notice === 'SPENT_UNCLEAR') {
    return (
      <Section title={t.title}>
        <Unclear record={record} arrived={[t.unclearRedeemed, finish('confirmRedeemed')]} missing={[t.unclearLost, finish('confirmLost')]} />
      </Section>
    );
  }
  if (record.state === 'REDEEM_SUBMITTED') {
    return (
      <Section title={t.title}>
        <p>{t.submitted}</p>
        {outcome && outcome.result !== 'SENT' && <SpendResult outcome={outcome} />}
        {submittedTxId && <SentTransaction id={submittedTxId} />}
      </Section>
    );
  }
  return (
    <Section title={t.title}>
      <Notice kind="warning">{now >= Number(expiryMs) ? t.expired : t.deadline(dateTime(expiryMs), `${strings.time.left}: ${timeLeft(expiryMs, now)}`)}</Notice>
      {outcome && <SpendResult outcome={outcome} />}
      {submittedTxId && (
        <>
          <Notice kind="warning">{strings.spend.notConfirmed}</Notice>
          <SentTransaction id={submittedTxId} />
        </>
      )}
      {changing ? (
        <SpendForm
          record={record}
          addressLabel={t.address}
          sendLabel={t.send}
          getQuote={(address) => redeems.quote(id, address)}
          send={(quote) => redeems.send(id, quote)}
          onSent={(result) => {
            setOutcome(result);
            setChanging(false);
          }}
        />
      ) : (
        <>
          {stored && (
            <>
              <p className="text-sm">{strings.spend.to}</p>
              <LongText text={stored.destination} />
              <Details rows={spendRows(stored.netSompi + stored.feeSompi, stored.feeSompi)} />
            </>
          )}
          {error && <Notice kind="error">{error}</Notice>}
          <Button disabled={busy || !stored} onClick={collect}>
            {busy ? strings.working : submittedTxId ? strings.spend.resend : t.collect}
          </Button>
        </>
      )}
      <div className="flex flex-wrap gap-3">
        <Button kind="secondary" disabled={busy} onClick={() => setChanging(!changing)}>
          {changing ? strings.cancel : t.change}
        </Button>
        <Link to={`/exchange/${id}/verify`} className={buttonClass.secondary}>
          {t.showResult}
        </Link>
      </div>
    </Section>
  );
}
