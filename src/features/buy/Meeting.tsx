import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useNow } from '@/components/hooks';
import { Button, buttonClass, CopyButton, Notice, ReadOnlyText, Section } from '@/components/ui';
import { contractPayload } from '@/core/buy';
import { AMBER_MIN_TIME_LEFT_MS } from '@/core/constants';
import { encodeContract } from '@/core/contractText';
import type { BuyRecord } from '@/core/types';
import { isAndroid, isShareCancelled, shareText } from '@/services/platform';
import { strings } from '@/strings';

const t = strings.buy;

export function ShareContract({ record }: { record: BuyRecord }) {
  const text = useMemo(() => encodeContract(contractPayload(record)), [record]);
  const [failed, setFailed] = useState(false);
  const share = () => {
    setFailed(false);
    shareText(text).catch((error: unknown) => setFailed(!isShareCancelled(error)));
  };
  return (
    <Section title={t.shareTitle}>
      <p>{t.shareIntro}</p>
      <ReadOnlyText label={t.contractText} text={text} />
      <div className="flex flex-wrap gap-3">
        {isAndroid && <Button onClick={share}>{t.share}</Button>}
        <CopyButton text={text} />
      </div>
      {failed && <Notice kind="error">{t.shareFailed}</Notice>}
    </Section>
  );
}

export function Meet({ record }: { record: BuyRecord }) {
  const left = Number(record.terms!.expiryMs) - useNow();
  return (
    <Section title={t.meetTitle}>
      {record.state === 'SECRET_REVEALED' && <Notice kind="info">{t.revealed}</Notice>}
      {left <= 0 && <Notice kind="info">{t.expiredWaiting}</Notice>}
      {left < AMBER_MIN_TIME_LEFT_MS && record.state === 'FUNDED' && <Notice kind="warning">{t.tooLate}</Notice>}
      <ol className="list-decimal space-y-1 pl-6">
        {t.meetOrder.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p>{t.meetOffline}</p>
      <Link to={`/exchange/${record.id}/reveal`} className={buttonClass.primary}>
        {t.openReveal}
      </Link>
    </Section>
  );
}
