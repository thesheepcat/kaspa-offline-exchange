import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { AddressField } from '@/components/AddressField';
import { useAction } from '@/components/hooks';
import { Button, describeError, Field, Notice, Page } from '@/components/ui';
import { checkBuyForm, createBuy, type BuyForm, type BuyProblem } from '@/core/buy';
import { DEFAULT_EXPIRY_DAYS } from '@/core/constants';
import { canTrade, exchanges, getSettings } from '@/services/app';
import { strings } from '@/strings';

const t = strings.buy;

export function NewBuy() {
  const navigate = useNavigate();
  const [form, setForm] = useState<BuyForm>({ sellerAddress: '', amount: '', expiryDays: String(DEFAULT_EXPIRY_DAYS), description: '' });
  const [problems, setProblems] = useState<BuyProblem[]>([]);
  const { busy, error, run } = useAction(describeError);
  if (!canTrade()) return <Navigate to="/" replace />;

  const change = (part: Partial<BuyForm>) => {
    setForm({ ...form, ...part });
    setProblems([]);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      const { network } = getSettings();
      const found = checkBuyForm(form, network, exchanges.list().exchanges);
      setProblems(found);
      if (found.length > 0) return;
      const { record, secrets } = createBuy(form, network, Date.now());
      await exchanges.save(record.id, record, secrets);
      await navigate(`/exchange/${record.id}`, { replace: true });
    });
  };
  return (
    <Page back="/" title={t.title}>
      <form className="space-y-4" onSubmit={submit} noValidate>
        {getSettings().network === 'mainnet' && <Notice kind="warning">{strings.settings.realKas}</Notice>}
        <AddressField label={t.sellerAddress} value={form.sellerAddress} onChange={(sellerAddress) => change({ sellerAddress })} />
        <p className="text-sm">{t.sellerAddressHint}</p>
        <Field label={t.amount} inputMode="decimal" autoComplete="off" value={form.amount} onChange={(event) => change({ amount: event.target.value })} />
        <Field label={t.expiry} inputMode="numeric" autoComplete="off" value={form.expiryDays} onChange={(event) => change({ expiryDays: event.target.value })} />
        <p className="text-sm">{t.expiryHint}</p>
        <Field
          label={t.description}
          autoComplete="off"
          autoCapitalize="sentences"
          value={form.description}
          onChange={(event) => change({ description: event.target.value })}
        />
        <p className="text-sm">{t.descriptionHint}</p>
        {problems.map((problem) => (
          <Notice key={problem} kind="error">
            {t.problems[problem]}
          </Notice>
        ))}
        {error && <Notice kind="error">{error}</Notice>}
        <Button type="submit" disabled={busy}>
          {busy ? strings.working : t.create}
        </Button>
      </form>
    </Page>
  );
}
