import { useMemo, useState, type FormEvent } from 'react';
import { dateTime, kas, timeLeft } from '@/components/format';
import { useAction, useNow } from '@/components/hooks';
import { QrCode } from '@/components/QrCode';
import { Button, Checkbox, CopyButton, describeError, Details, LongText, Notice, Section, TextArea } from '@/components/ui';
import { ENABLED_NETWORKS } from '@/config';
import { GREEN_MIN_TIME_LEFT_MS, READY_CONFIRMATIONS } from '@/core/constants';
import { checkContract, parseContract, type ContractPayload } from '@/core/contractText';
import { confirmationsOf, expectedRedeemFee, temporaryAddress, withContract } from '@/core/sell';
import type { SellRecord } from '@/core/types';
import { monitor, rpc } from '@/services/app';
import { strings } from '@/strings';
import { modifySell } from './modifySell';

const t = strings.sell;

/** AWAITING_CONTRACT: the address for the buyer. */
export function TemporaryAddress({ record }: { record: SellRecord }) {
  const address = useMemo(() => temporaryAddress(record), [record]);
  return (
    <Section title={t.addressTitle}>
      <p>{t.addressIntro}</p>
      <LongText testId="temporary-address" text={address} />
      <QrCode text={address} label={t.address} />
      <CopyButton text={address} />
    </Section>
  );
}

/** The checks of section 8.2 that need no connection. */
function Review({ record, payload, onBack }: { record: SellRecord; payload: ContractPayload; onBack: () => void }) {
  const now = useNow();
  const [accepted, setAccepted] = useState(false);
  const { busy, error, run } = useAction(describeError);
  const problems = checkContract(payload, record, now);
  const blocked = problems.some((problem) => problem !== 'AMOUNT_TOO_LOW');
  const isLow = problems.includes('AMOUNT_TOO_LOW');
  const save = async () => {
    await modifySell(record.id, (current) => withContract(current, payload, accepted, Date.now()));
    void monitor.check(record.id);
  };
  return (
    <>
      <Details
        rows={[
          [t.buyerDescription, payload.description || strings.exchange.noDescription],
          [t.locked, kas(payload.amountSompi)],
          [strings.exchange.expires, dateTime(payload.expiryMs)],
          [strings.time.left, timeLeft(payload.expiryMs, now)],
        ]}
      />
      {problems.map((problem) => (
        <Notice key={problem} kind={problem === 'AMOUNT_TOO_LOW' ? 'warning' : 'error'}>
          {t.contractProblems[problem]}
        </Notice>
      ))}
      {isLow && !blocked && (
        <Checkbox label={t.acceptLower(kas(payload.amountSompi), kas(record.agreedAmountSompi))} checked={accepted} onChange={setAccepted} />
      )}
      {error && <Notice kind="error">{error}</Notice>}
      <div className="flex flex-wrap gap-3">
        <Button kind="secondary" onClick={onBack}>
          {strings.cancel}
        </Button>
        {!blocked && (
          <Button disabled={busy || (isLow && !accepted)} onClick={() => run(save)}>
            {t.import}
          </Button>
        )}
      </div>
    </>
  );
}

export function ImportContract({ record }: { record: SellRecord }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [payload, setPayload] = useState<ContractPayload | null>(null);
  const review = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseContract(text, ENABLED_NETWORKS.includes('simnet'));
    if (parsed.ok) setPayload(parsed.value);
    else setError(t.parseErrors[parsed.error]);
  };
  return (
    <Section title={t.importTitle}>
      {payload ? (
        <Review record={record} payload={payload} onBack={() => setPayload(null)} />
      ) : (
        <form className="space-y-3" onSubmit={review}>
          <p>{t.importIntro}</p>
          <TextArea
            label={t.contractText}
            value={text}
            onChange={(value) => {
              setText(value);
              setError(null);
            }}
          />
          {error && <Notice kind="error">{error}</Notice>}
          <Button type="submit" disabled={!text.trim()}>
            {t.review}
          </Button>
        </form>
      )}
    </Section>
  );
}

/** What B gets, and how well it is confirmed. */
export function ContractDetails({ record }: { record: SellRecord }) {
  const now = useNow();
  const fee = useMemo(() => expectedRedeemFee(record), [record]);
  const [busy, setBusy] = useState(false);
  const amount = BigInt(record.contractUtxo!.amountSompi);
  const confirmations = confirmationsOf(record);
  const checkAgain = () => {
    setBusy(true);
    rpc.disconnect(record.network);
    void monitor.check(record.id).finally(() => setBusy(false));
  };
  return (
    <Section title={t.contractTitle}>
      <Details
        rows={[
          [t.locked, kas(amount)],
          [t.fee, kas(fee)],
          [t.net, kas(amount - fee)],
          [t.confirmations, confirmations === null ? t.unknown : t.ofNeeded(confirmations.toString(), READY_CONFIRMATIONS.toString())],
        ]}
      />
      {Number(record.terms!.expiryMs) - now < GREEN_MIN_TIME_LEFT_MS && <Notice kind="error">{t.shortTime}</Notice>}
      <p className="text-sm">{t.nodeTrust}</p>
      <Button kind="secondary" disabled={busy} onClick={checkAgain}>
        {busy ? strings.check.running : t.anotherNode}
      </Button>
    </Section>
  );
}
