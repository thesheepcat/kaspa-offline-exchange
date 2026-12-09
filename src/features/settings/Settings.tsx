import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { isNewPasswordValid, NewPasswordFields } from '@/components/NewPasswordFields';
import { useAction } from '@/components/hooks';
import { applyTheme } from '@/components/theme';
import { Button, describeError, Details, Notice, Page, PasswordField, Radio, Section } from '@/components/ui';
import type { Settings as StoredSettings } from '@/core/settings';
import { getSettings, saveSettings, vault } from '@/services/app';
import type { ModuleStatus, WasmStatus } from '@/services/wasm';
import { strings } from '@/strings';
import { Connection } from './Connection';

const t = strings.settings;
const EMPTY = { password: '', repeated: '' };

function ChangePassword() {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const changed = await vault.changePassword(current, next.password);
      setResult(changed ? { kind: 'success', text: t.changed } : { kind: 'error', text: strings.password.wrong });
      if (changed) setNext(EMPTY);
    } catch (error) {
      setResult({ kind: 'error', text: describeError(error) });
    }
    setCurrent('');
    setBusy(false);
  };
  return (
    <form className="space-y-3" onSubmit={(event) => void submit(event)}>
      <PasswordField label={strings.password.current} value={current} onChange={setCurrent} />
      <NewPasswordFields label={strings.password.next} value={next} onChange={setNext} />
      {result && <Notice kind={result.kind}>{result.text}</Notice>}
      <Button type="submit" disabled={busy || !current || !isNewPasswordValid(next)}>
        {busy ? strings.working : t.changePassword}
      </Button>
    </form>
  );
}

function Theme() {
  const [theme, setTheme] = useState(() => getSettings().theme);
  const { error, run } = useAction(describeError);
  const show = (next: StoredSettings['theme']) => {
    applyTheme(next);
    setTheme(next);
  };
  const choose = (next: StoredSettings['theme']) => {
    show(next);
    run(() => saveSettings({ theme: next }).finally(() => show(getSettings().theme))); // the old one again if saving fails
  };
  return (
    <Section title={t.theme}>
      {(['light', 'dark'] as const).map((value) => (
        <Radio key={value} name="theme" label={t[value]} checked={theme === value} onChoose={() => choose(value)} />
      ))}
      {error && <Notice kind="error">{error}</Notice>}
    </Section>
  );
}

const moduleVersion = ({ ok, detail }: ModuleStatus) => (ok ? detail : t.notLoaded);

function About({ wasm }: { wasm: WasmStatus }) {
  return (
    <Section title={t.about}>
      <Details
        rows={[
          [t.version, `v${__APP_VERSION__}`],
          [t.sdk, moduleVersion(wasm.kaspa)],
          [t.engine, moduleVersion(wasm.engine)],
        ]}
      />
      <Link to="/platform-check" className="inline-block py-2 underline">
        {t.platformCheck}
      </Link>
    </Section>
  );
}

export function Settings({ wasm, onLock }: { wasm: WasmStatus; onLock: () => void }) {
  return (
    <Page back="/" title={t.title}>
      <Connection />
      <Theme />
      <Section title={t.security}>
        <Button kind="secondary" onClick={onLock}>
          {t.lock}
        </Button>
        <ChangePassword />
      </Section>
      <About wasm={wasm} />
    </Page>
  );
}
