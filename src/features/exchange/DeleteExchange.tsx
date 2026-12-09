import { useState } from 'react';
import { useNavigate } from 'react-router';
import { PasswordPrompt } from '@/components/PasswordPrompt';
import { Checkbox, Notice } from '@/components/ui';
import type { ExchangeRecord } from '@/core/types';
import { exchanges, vault } from '@/services/app';
import { strings } from '@/strings';

const t = strings.remove;
const WITHOUT_FUNDS = new Set<ExchangeRecord['state']>(['DRAFT', 'REDEEMED', 'REFUNDED', 'LOST']);

export function DeleteExchange({ record }: { record: ExchangeRecord }) {
  const navigate = useNavigate();
  const [understood, setUnderstood] = useState(false);
  const remove = async (password: string) => {
    if (!(await vault.verifyPassword(password))) return strings.password.wrong;
    await exchanges.remove(record.id);
    await navigate('/', { replace: true });
    return null;
  };
  return (
    <>
      <Notice kind="warning">
        <p>{t.warning}</p>
        {!WITHOUT_FUNDS.has(record.state) && <p className="font-semibold">{t.funds}</p>}
      </Notice>
      <Checkbox label={t.understand} checked={understood} onChange={setUnderstood} />
      <PasswordPrompt action={t.action} disabled={!understood} onSubmit={remove} />
    </>
  );
}
