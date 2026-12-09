import { useMemo, useState } from 'react';
import { dateTime, kas } from '@/components/format';
import { useAction, useCheckResult, useNow } from '@/components/hooks';
import { QrCode } from '@/components/QrCode';
import { Button, CopyButton, describeError, Details, LongText, Notice, Section } from '@/components/ui';
import { formatKas } from '@/core/amount';
import { exchangeAddress, expectedFee, fundingProblem } from '@/core/buy';
import { selectFunding, toStoredUtxo, type ChainUtxo } from '@/core/funding';
import { afterBuyAction } from '@/core/states';
import type { BuyRecord } from '@/core/types';
import { monitor } from '@/services/app';
import { strings } from '@/strings';
import { modifyBuy } from './modifyBuy';

const t = strings.buy;

function Cancel({ id }: { id: string }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction(describeError);
  if (!asking) {
    return (
      <Button kind="secondary" onClick={() => setAsking(true)}>
        {t.cancel}
      </Button>
    );
  }
  return (
    <>
      <Notice kind="warning">{t.cancelQuestion}</Notice>
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => setAsking(false)}>{t.keep}</Button>
        <Button
          kind="danger"
          disabled={busy}
          onClick={() => run(() => modifyBuy(id, (current) => ({ ...current, state: afterBuyAction(current.state, 'cancel') })))}
        >
          {t.cancelConfirm}
        </Button>
      </div>
    </>
  );
}

/** A payment with another amount. */
function OtherPayment({ record, utxo, acceptable }: { record: BuyRecord; utxo: ChainUtxo; acceptable: boolean }) {
  const [asking, setAsking] = useState(false);
  const { busy, error, run } = useAction(describeError);
  const accept = async () => {
    await modifyBuy(record.id, (current) => {
      if (current.state !== 'AWAITING_FUNDS') throw new Error('Not waiting for a payment');
      return { ...current, contractUtxo: toStoredUtxo(utxo) };
    });
    await monitor.check(record.id);
  };
  return (
    <li className="space-y-2">
      <p className="font-semibold">{kas(utxo.amount)}</p>
      <LongText text={utxo.transactionId} />
      {!acceptable && <p>{t.notAcceptable}</p>}
      {acceptable && !asking && (
        <Button kind="secondary" onClick={() => setAsking(true)}>
          {t.accept}
        </Button>
      )}
      {asking && (
        <>
          <Notice kind="warning">{t.acceptWarning(kas(utxo.amount), kas(record.agreedAmountSompi))}</Notice>
          {error && <Notice kind="error">{error}</Notice>}
          <div className="flex flex-wrap gap-3">
            <Button kind="secondary" onClick={() => setAsking(false)}>
              {strings.cancel}
            </Button>
            <Button disabled={busy} onClick={() => run(accept)}>
              {t.acceptConfirm}
            </Button>
          </div>
        </>
      )}
    </li>
  );
}

/** AWAITING_FUNDS: what to pay and what arrived. */
export function Payment({ record }: { record: BuyRecord }) {
  const { view } = useCheckResult(record.id);
  const now = useNow();
  const { network } = record;
  const amount = BigInt(record.agreedAmountSompi);
  const address = useMemo(() => exchangeAddress(record), [record]);
  const fees = useMemo(() => [expectedFee(record, amount, 'redeem'), expectedFee(record, amount, 'refund')], [record, amount]);
  const expiryMs = Number(record.terms!.expiryMs);
  const problem = fundingProblem(record);
  const arrived = view?.contractUtxos ?? [];

  // Something arrived: never invite A to pay a second time.
  if (record.contractUtxo || arrived.length > 0) {
    const { acceptable } = selectFunding(arrived, amount);
    return (
      <Section title={t.arrived}>
        {record.contractUtxo ? (
          <p>{kas(record.contractUtxo.amountSompi)}</p>
        ) : (
          <ul className="space-y-4">
            {arrived.map((utxo) => (
              <OtherPayment key={`${utxo.transactionId}:${utxo.index}`} record={record} utxo={utxo} acceptable={acceptable.includes(utxo)} />
            ))}
          </ul>
        )}
      </Section>
    );
  }
  return (
    <Section title={t.payTitle}>
      {problem || now >= expiryMs ? (
        <Notice kind="error">{problem ? t.paymentProblem[problem] : t.expiredUnpaid}</Notice>
      ) : (
        <>
          <p>{t.payOnce(strings.networks[network])}</p>
          <p className="text-sm">{t.amountToSend}</p>
          <p data-testid="amount" className="text-xl font-bold select-text">
            {kas(amount)}
          </p>
          <CopyButton text={formatKas(amount)} name={t.copyAmount} />
          <p className="text-sm">{t.address}</p>
          <LongText testId="contract-address" text={address} />
          <QrCode text={address} label={t.address} />
          <CopyButton text={address} name={t.copyAddress} />
          <Details
            rows={[
              [t.sellerGets, kas(amount - fees[0])],
              [t.refundGets, kas(amount - fees[1])],
              [strings.exchange.expires, dateTime(expiryMs)],
            ]}
          />
          <p className="text-sm">{t.feeNote}</p>
          <p role="status">{t.waiting}</p>
        </>
      )}
      <Cancel id={record.id} />
    </Section>
  );
}
