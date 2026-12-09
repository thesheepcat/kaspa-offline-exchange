import { dateTime, kas, timeLeft } from '@/components/format';
import { useNow } from '@/components/hooks';
import { Details } from '@/components/ui';
import type { ExchangeRecord } from '@/core/types';
import { strings } from '@/strings';

const t = strings.exchange;
const FINISHED = new Set<ExchangeRecord['state']>(['REDEEMED', 'REFUNDED', 'CANCELLED', 'LOST']);

export function ExchangeSummary({ exchange }: { exchange: ExchangeRecord }) {
  const { role, description, contractUtxo, agreedAmountSompi, state, terms, network } = exchange;
  const now = useNow();
  const rows: [string, string][] = [
    [t.amount, kas(contractUtxo?.amountSompi ?? agreedAmountSompi)],
    [t.state, t.states[state]],
  ];
  if (terms) rows.push([t.expires, dateTime(terms.expiryMs)]);
  if (terms && !FINISHED.has(state)) rows.push([strings.time.left, timeLeft(terms.expiryMs, now)]);
  return (
    <div className="space-y-1">
      <p className="font-semibold break-words">
        {t[role]}: {description || t.noDescription}
      </p>
      <Details rows={rows} />
      <p className="text-xs">{strings.networks[network]}</p>
    </div>
  );
}
