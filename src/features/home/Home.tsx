import { Link } from 'react-router';
import { dateTime } from '@/components/format';
import { useStoredData } from '@/components/hooks';
import { buttonClass, describeError, Notice, Page } from '@/components/ui';
import { ExchangeSummary } from '@/features/exchange/ExchangeSummary';
import { canTrade, exchanges } from '@/services/app';
import { strings } from '@/strings';

const t = strings.home;

function read() {
  try {
    return { ...exchanges.list(), error: null };
  } catch (error) {
    return { exchanges: [], unreadable: 0, error: describeError(error) };
  }
}

export function Home() {
  useStoredData();
  const { exchanges: list, unreadable, error } = read();
  return (
    <Page title={t.title}>
      {canTrade() && (
        <nav aria-label={t.start} className="flex gap-3">
          <Link to="/buy" className={buttonClass.primary}>
            {t.buy}
          </Link>
          <Link to="/sell" className={buttonClass.primary}>
            {t.sell}
          </Link>
        </nav>
      )}
      {error ? <Notice kind="error">{error}</Notice> : list.length === 0 && <p>{t.empty}</p>}
      {list
        .filter(({ state, terms }) => state === 'SECRET_VERIFIED' && terms)
        .map(({ id, description, terms }) => (
          <Notice key={id} kind="warning">
            <Link to={`/exchange/${id}`} className="underline">
              {strings.sell.collect.reminder(description || strings.exchange.noDescription, dateTime(terms!.expiryMs))}
            </Link>
          </Notice>
        ))}
      {unreadable > 0 && <Notice kind="warning">{t.unreadable}</Notice>}
      <ul className="space-y-3">
        {[...list]
          .sort((a, b) => b.createdAtMs - a.createdAtMs)
          .map((exchange) => (
            <li key={exchange.id}>
              <Link to={`/exchange/${exchange.id}`} className="block rounded-xl border border-slate-300 p-4 dark:border-slate-700">
                <ExchangeSummary exchange={exchange} />
              </Link>
            </li>
          ))}
      </ul>
      <nav aria-label={t.more} className="flex flex-wrap gap-3">
        <Link to="/restore" className={buttonClass.secondary}>
          {t.restore}
        </Link>
        <Link to="/settings" className={buttonClass.secondary}>
          {t.settings}
        </Link>
      </nav>
    </Page>
  );
}
