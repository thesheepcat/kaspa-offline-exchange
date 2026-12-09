import { useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router';
import { PasswordPrompt } from '@/components/PasswordPrompt';
import { Button, describeError, Notice, Page, Section, TextArea } from '@/components/ui';
import { MAX_IMPORT_LENGTH } from '@/core/constants';
import { ExchangeSummary } from '@/features/exchange/ExchangeSummary';
import { exchanges } from '@/services/app';
import type { BackupContent } from '@/services/exchanges';
import { strings } from '@/strings';

const t = strings.backup;

export function Restore() {
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<BackupContent | null>(null);

  const store = async (content: BackupContent, replace: boolean) => {
    const { id } = await exchanges.restore(content, replace);
    await navigate(`/exchange/${id}`, { replace: true });
  };
  const submit = async (password: string) => {
    const opened = await exchanges.openBackup(text, password);
    if (!opened.ok) return t.errors[opened.error];
    if (exchanges.get(opened.content.exchange.id)) setConflict(opened.content);
    else await store(opened.content, false);
    return null;
  };
  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setError(null);
    if (!file) return;
    if (file.size > MAX_IMPORT_LENGTH) setError(t.errors.TOO_LARGE);
    else setText(await file.text());
  };

  if (conflict) {
    return (
      <Page title={t.existsTitle}>
        <Notice kind="warning">{t.existsWarning}</Notice>
        <Section title={t.here}>
          <ExchangeSummary exchange={exchanges.get(conflict.exchange.id)!} />
        </Section>
        <Section title={t.inBackup}>
          <ExchangeSummary exchange={conflict.exchange} />
        </Section>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="flex flex-wrap gap-3">
          <Button onClick={() => setConflict(null)}>{strings.cancel}</Button>
          <Button kind="danger" onClick={() => void store(conflict, true).catch((cause: unknown) => setError(describeError(cause)))}>
            {t.replace}
          </Button>
        </div>
      </Page>
    );
  }
  return (
    <Page back="/" title={t.restoreTitle}>
      <TextArea label={t.paste} value={text} onChange={setText} />
      <label className="block space-y-1">
        <span className="text-sm">{t.openFile}</span>
        <input type="file" accept=".txt,text/plain" className="block min-h-11 w-full" onChange={(event) => void readFile(event)} />
      </label>
      {error && <Notice kind="error">{error}</Notice>}
      <PasswordPrompt label={t.oldPassword} action={t.restore} disabled={!text.trim()} onSubmit={submit} />
    </Page>
  );
}
