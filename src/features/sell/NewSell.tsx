import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useAction } from '@/components/hooks';
import { Button, describeError, Field, Notice, Page } from '@/components/ui';
import { checkSellForm, createSell, type SellForm, type SellProblem } from '@/core/sell';
import { canTrade, exchanges, getSettings } from '@/services/app';
import { strings } from '@/strings';

const t = strings.sell;

export function NewSell() {
  const navigate = useNavigate();
  const [form, setForm] = useState<SellForm>({ amount: '', description: '' });
  const [problems, setProblems] = useState<SellProblem[]>([]);
  const { busy, error, run } = useAction(describeError);
  if (!canTrade()) return <Navigate to="/" replace />;

  const change = (part: Partial<SellForm>) => {
    setForm({ ...form, ...part });
    setProblems([]);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      const found = checkSellForm(form);
      setProblems(found);
      if (found.length > 0) return;
      const { record, secrets } = createSell(form, getSettings().network, Date.now());
      await exchanges.save(record.id, record, secrets);
      await navigate(`/exchange/${record.id}`, { replace: true });
    });
  };
  return (
    <Page back="/" title={t.title}>
      <form className="space-y-4" onSubmit={submit} noValidate>
        {getSettings().network === 'mainnet' && <Notice kind="warning">{strings.settings.realKas}</Notice>}
        <Field label={t.amount} inputMode="decimal" autoComplete="off" value={form.amount} onChange={(event) => change({ amount: event.target.value })} />
        <Field
          label={t.description}
          autoComplete="off"
          autoCapitalize="sentences"
          value={form.description}
          onChange={(event) => change({ description: event.target.value })}
        />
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
