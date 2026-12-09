import { useCallback, useState } from 'react';
import { dateTime } from '@/components/format';
import { useCheckResult, usePolling } from '@/components/hooks';
import { Button, Details, Notice, Section } from '@/components/ui';
import type { ExchangeRecord } from '@/core/types';
import { monitor } from '@/services/app';
import { strings } from '@/strings';

const t = strings.check;
const FAST_MS = 5_000;
const SLOW_MS = 60_000;
const RETRY_MS = 15_000;
const IS_WAITING = new Set<ExchangeRecord['state']>(['AWAITING_FUNDS', 'REFUND_SUBMITTED', 'REDEEM_SUBMITTED']);

/** Keeps the exchange up to date while its page is open, and says how current the information is. */
export function CheckStatus({ record }: { record: ExchangeRecord }) {
  const { id, lastCheck, state } = record;
  const { notice, failure } = useCheckResult(id);
  const [busy, setBusy] = useState(false);
  const check = useCallback(() => monitor.check(id), [id]);
  usePolling(check, failure ? RETRY_MS : IS_WAITING.has(state) || notice === 'CONFIRMING' ? FAST_MS : SLOW_MS);

  const checkNow = () => {
    setBusy(true);
    void check().finally(() => setBusy(false));
  };
  return (
    <Section title={t.title}>
      {failure && <Notice kind="warning">{t.failures[failure]}</Notice>}
      {notice && <Notice kind={notice === 'CONFIRMING' ? 'info' : 'warning'}>{t.notices[notice]}</Notice>}
      {lastCheck ? (
        <Details
          rows={[
            [t.last, dateTime(lastCheck.deviceTimeMs)],
            [t.node, lastCheck.nodeUrl],
          ]}
        />
      ) : (
        <p>{t.never}</p>
      )}
      <Button kind="secondary" disabled={busy} onClick={checkNow}>
        {busy ? t.running : t.now}
      </Button>
    </Section>
  );
}
