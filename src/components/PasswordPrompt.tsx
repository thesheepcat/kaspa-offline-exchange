import { useState, type FormEvent } from 'react';
import { strings } from '@/strings';
import { Button, describeError, Notice, PasswordField } from './ui';

interface Props {
  action: string;
  /** Returns an error message, or null when done. */
  onSubmit: (password: string) => Promise<string | null>;
  label?: string;
  disabled?: boolean;
}

/** One password field with its button. Clears the password after every attempt. */
export function PasswordPrompt({ action, onSubmit, label = strings.password.label, disabled }: Props) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setError(await onSubmit(password));
    } catch (cause) {
      setError(describeError(cause));
    } finally {
      setPassword('');
      setBusy(false);
    }
  };

  return (
    <form className="space-y-3" onSubmit={(event) => void submit(event)}>
      <PasswordField label={label} value={password} onChange={setPassword} />
      {error && <Notice kind="error">{error}</Notice>}
      <Button type="submit" disabled={busy || disabled || !password}>
        {busy ? strings.working : action}
      </Button>
    </form>
  );
}
