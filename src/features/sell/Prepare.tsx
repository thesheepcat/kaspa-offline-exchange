import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { AddressField } from '@/components/AddressField';
import { useAction, useNow } from '@/components/hooks';
import { Button, buttonClass, describeError, LongText, Notice, Section } from '@/components/ui';
import { GREEN_MIN_TIME_LEFT_MS } from '@/core/constants';
import { isContractConfirmed, parsePayout, withPayout } from '@/core/sell';
import type { SellRecord } from '@/core/types';
import { meetings, monitor } from '@/services/app';
import { strings } from '@/strings';
import { modifySell } from './modifySell';

const t = strings.sell;

/** Section 8.3: enter the address, then compare it with the wallet. */
export function Payout({ record }: { record: SellRecord }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const [candidate, setCandidate] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const { busy, error, run } = useAction(describeError);
  const { destination } = record;

  const next = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parsePayout(text, record);
    setInvalid(parsed === null);
    setCandidate(parsed);
  };
  const confirm = (address: string) =>
    run(async () => {
      await modifySell(record.id, (current) => withPayout(current, address));
      setCandidate(null);
      setEditing(false);
      void monitor.check(record.id);
    });

  if (candidate) {
    return (
      <Section title={t.payoutTitle}>
        <p>{t.payoutCompare}</p>
        <LongText testId="payout" text={candidate} />
        {error && <Notice kind="error">{error}</Notice>}
        <div className="flex flex-wrap gap-3">
          <Button kind="secondary" disabled={busy} onClick={() => setCandidate(null)}>
            {strings.cancel}
          </Button>
          <Button disabled={busy} onClick={() => confirm(candidate)}>
            {t.payoutConfirm}
          </Button>
        </div>
      </Section>
    );
  }
  if (destination && !editing) {
    return (
      <Section title={t.payoutTitle}>
        <LongText testId="payout" text={destination} />
        <Button kind="secondary" onClick={() => setEditing(true)}>
          {t.payoutChange}
        </Button>
      </Section>
    );
  }
  return (
    <Section title={t.payoutTitle}>
      <form className="space-y-3" onSubmit={next}>
        <p>{t.payoutIntro}</p>
        <AddressField
          label={t.payout}
          value={text}
          onChange={(value) => {
            setText(value);
            setInvalid(false);
          }}
        />
        {invalid && <Notice kind="error">{t.payoutInvalid}</Notice>}
        <div className="flex flex-wrap gap-3">
          {editing && (
            <Button kind="secondary" onClick={() => setEditing(false)}>
              {strings.cancel}
            </Button>
          )}
          <Button type="submit" disabled={!text.trim()}>
            {t.payoutNext}
          </Button>
        </div>
      </form>
    </Section>
  );
}

export function Checklist({ record }: { record: SellRecord }) {
  const now = useNow();
  const ready = record.state === 'READY';
  const items = {
    confirmed: isContractConfirmed(record),
    payout: record.destination !== null,
    backup: record.backupConfirmed,
    time: Number(record.terms!.expiryMs) - now >= GREEN_MIN_TIME_LEFT_MS,
    offline: meetings.isEngineWorking(),
  };
  const complete = ready && Object.values(items).every(Boolean);
  return (
    <Section title={complete ? t.ready : t.notReady}>
      <ul className="space-y-1">
        {(Object.keys(items) as (keyof typeof items)[]).map((name) => (
          <li key={name}>
            <span aria-hidden>{items[name] ? '✓' : '✗'}</span> {t.checklist[name]}: {items[name] ? t.yes : t.no}
          </li>
        ))}
      </ul>
      {ready && (
        <>
          <ol className="list-decimal space-y-1 pl-6">
            {t.meetOrder.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <Notice kind="warning">{t.meetNever}</Notice>
          <Link to={`/exchange/${record.id}/verify`} className={complete ? buttonClass.primary : buttonClass.secondary}>
            {t.openVerify}
          </Link>
        </>
      )}
    </Section>
  );
}
