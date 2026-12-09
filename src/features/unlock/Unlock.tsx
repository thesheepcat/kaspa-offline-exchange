import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { isNewPasswordValid, NewPasswordFields } from '@/components/NewPasswordFields';
import { PasswordPrompt } from '@/components/PasswordPrompt';
import { Button, Checkbox, describeError, Notice, Page } from '@/components/ui';
import { vault } from '@/services/app';
import { strings } from '@/strings';

const t = strings.unlock;

function Create({ onUnlocked }: { onUnlocked: () => void }) {
  const [value, setValue] = useState({ password: '', repeated: '' });
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    try {
      await vault.create(value.password);
      onUnlocked();
    } catch (cause) {
      setError(describeError(cause));
      setBusy(false);
    }
  };
  return (
    <form className="space-y-4" onSubmit={(event) => void submit(event)}>
      <p>{t.createIntro}</p>
      <NewPasswordFields label={strings.password.label} value={value} onChange={setValue} />
      <Notice kind="warning">{t.noRecovery}</Notice>
      <Checkbox label={t.understand} checked={understood} onChange={setUnderstood} />
      {error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" disabled={busy || !understood || !isNewPasswordValid(value)}>
        {busy ? strings.working : t.create}
      </Button>
    </form>
  );
}

export function Unlock({ onUnlocked }: { onUnlocked: () => void }) {
  const { status } = vault;
  const unlock = async (password: string) => {
    if (!(await vault.unlock(password))) return strings.password.wrong;
    onUnlocked();
    return null;
  };
  return (
    <Page title={status === 'new' ? t.createTitle : t.title}>
      {status === 'new' && <Create onUnlocked={onUnlocked} />}
      {status === 'locked' && <PasswordPrompt action={t.unlock} onSubmit={unlock} />}
      {status === 'unreadable' && <Notice kind="error">{t.unreadable}</Notice>}
      <Link to="/platform-check" className="inline-block py-2 text-sm underline">
        {strings.settings.platformCheck}
      </Link>
    </Page>
  );
}
