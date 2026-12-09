import type { ReactNode } from 'react';
import { useParams } from 'react-router';
import { useExchange } from '@/components/hooks';
import { Notice, Page, Section } from '@/components/ui';
import { BackupExport } from '@/features/backup/BackupExport';
import { BuyPanel } from '@/features/buy/BuyPanel';
import { SellPanel } from '@/features/sell/SellPanel';
import { canTrade } from '@/services/app';
import { strings } from '@/strings';
import { CheckStatus } from './CheckStatus';
import { DeleteExchange } from './DeleteExchange';
import { ExchangeSummary } from './ExchangeSummary';
import { RevealKey } from './RevealKey';

/** Rarely used parts stay closed, so that the next action is easy to find. */
const Folded = ({ title, children }: { title: string; children: ReactNode }) => (
  <details className="rounded-xl border border-slate-300 dark:border-slate-700">
    <summary className="min-h-11 cursor-pointer p-4 font-semibold">{title}</summary>
    <div className="space-y-3 p-4 pt-0" role="region" aria-label={title}>
      {children}
    </div>
  </details>
);

export function Exchange() {
  const { id = '' } = useParams();
  const exchange = useExchange(id);
  if (!exchange) {
    return (
      <Page back="/" title={strings.home.title}>
        <Notice kind="error">{strings.exchange.notFound}</Notice>
      </Page>
    );
  }
  const isDraft = exchange.state === 'DRAFT';
  return (
    <Page key={id} back="/" title={strings.exchange[exchange.role]} network={exchange.network}>
      <Section title={strings.exchange.details}>
        <ExchangeSummary exchange={exchange} />
      </Section>
      {!canTrade() && <Notice kind="error">{strings.exchange.blocked}</Notice>}
      {canTrade() && exchange.role === 'buy' && <BuyPanel record={exchange} />}
      {canTrade() && exchange.role === 'sell' && <SellPanel record={exchange} />}
      {!isDraft && exchange.terms && <CheckStatus record={exchange} />}
      {!(isDraft && canTrade()) && (
        <Folded title={strings.backup.title}>
          <BackupExport id={id} />
        </Folded>
      )}
      <Folded title={strings.key.title}>
        <RevealKey id={id} />
      </Folded>
      <Folded title={strings.remove.title}>
        <DeleteExchange record={exchange} />
      </Folded>
    </Page>
  );
}
