import { useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { Link } from 'react-router';
import { IS_TEST_BUILD } from '@/config';
import type { NetworkId } from '@/core/htlc';
import { getSettings } from '@/services/app';
import { copyText } from '@/services/platform';
import { StorageError } from '@/services/storage';
import { strings } from '@/strings';
import { useConnection } from './hooks';
import { PageHeading } from './PageHeading';

const BUTTON = 'inline-flex min-h-11 items-center justify-center rounded-lg px-4 py-2 font-medium disabled:opacity-50';
export const buttonClass = {
  primary: `${BUTTON} bg-teal-700 text-white`,
  secondary: `${BUTTON} border border-slate-500`,
  danger: `${BUTTON} bg-red-700 text-white`,
  inverse: `${BUTTON} bg-white text-black`,
} as const;

export function Button({ kind = 'primary', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: keyof typeof buttonClass }) {
  return <button type="button" className={buttonClass[kind]} {...props} />;
}

export function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm">{label}</span>
      <input
        className="min-h-11 w-full rounded-lg border border-slate-500 bg-transparent px-3"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        {...props}
      />
    </label>
  );
}

export function PasswordField(props: { label: string; value: string; onChange: (value: string) => void; isNew?: boolean }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="space-y-1">
      <Field
        label={props.label}
        type={visible ? 'text' : 'password'}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        autoComplete={props.isNew ? 'new-password' : 'current-password'}
        required
      />
      <Checkbox label={strings.password.show} checked={visible} onChange={setVisible} />
    </div>
  );
}

export function Checkbox(props: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input type="checkbox" className="size-5 shrink-0" checked={props.checked} onChange={(event) => props.onChange(event.target.checked)} />
      <span>{props.label}</span>
    </label>
  );
}

export function Radio(props: { name: string; label: string; checked: boolean; disabled?: boolean; onChoose: () => void }) {
  return (
    <label className="flex min-h-11 items-center gap-3">
      <input type="radio" name={props.name} className="size-5 shrink-0" checked={props.checked} disabled={props.disabled} onChange={props.onChoose} />
      <span>{props.label}</span>
    </label>
  );
}

const NOTICE = {
  info: ['ℹ', 'border-slate-400'],
  warning: ['⚠', 'border-amber-500'],
  error: ['✗', 'border-red-600'],
  success: ['✓', 'border-emerald-600'],
} as const;

export function Notice({ kind, children }: { kind: keyof typeof NOTICE; children: ReactNode }) {
  const [icon, color] = NOTICE[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`flex gap-3 rounded-lg border-l-4 bg-slate-100 p-3 dark:bg-slate-900 ${color}`}>
      <span aria-hidden>{icon}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="space-y-3 rounded-xl border border-slate-300 p-4 dark:border-slate-700">
      <h2 id={id} className="font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

interface PageProps {
  title: string;
  /** The page that "Back" opens. */
  back?: string;
  /** The network of the exchange on this page. Elsewhere, the one for new exchanges. */
  network?: NetworkId;
  children: ReactNode;
}

export function Page({ title, back, network, children }: PageProps) {
  const shown = network ?? getSettings().network;
  const connection = useConnection(shown);
  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <header className="space-y-2">
        {back && (
          <Link to={back} className="inline-block py-2 underline">
            {strings.back}
          </Link>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <p className={shown === 'mainnet' ? 'font-semibold' : 'rounded bg-amber-300 px-2 py-0.5 font-semibold text-black'}>{strings.networks[shown]}</p>
          <p role="status">{strings.connection[connection]}</p>
        </div>
        {IS_TEST_BUILD && <p className="bg-red-700 p-1 text-center text-sm font-semibold text-white">{strings.testBuild}</p>}
        <PageHeading title={title} />
      </header>
      {children}
    </main>
  );
}

export function TextArea({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm">{label}</span>
      <textarea
        aria-label={label}
        rows={5}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoCapitalize="none"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        className="w-full rounded-lg border border-slate-500 bg-transparent p-3 font-mono text-xs break-all"
      />
    </label>
  );
}

export function ReadOnlyText({ label, text }: { label: string; text: string }) {
  return (
    <label className="block space-y-1">
      <span className="text-sm">{label}</span>
      <textarea
        readOnly
        aria-label={label}
        rows={5}
        value={text}
        className="w-full rounded-lg border border-slate-500 bg-transparent p-3 font-mono text-xs break-all"
      />
    </label>
  );
}

/** Names and values, one pair per line. */
export function Details({ rows }: { rows: readonly (readonly [string, string])[] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {rows.map(([name, value]) => (
        <div key={name} className="contents">
          <dt>{name}</dt>
          <dd className="min-w-0 text-right break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** An address or ID in full, so that it can be compared. */
export const LongText = ({ text, testId }: { text: string; testId?: string }) => (
  <p data-testid={testId} className="font-mono text-sm break-all select-text">
    {text}
  </p>
);

export function CopyButton({ text, name = strings.copy }: { text: string; name?: string }) {
  const [label, setLabel] = useState<string>(name);
  const copy = () =>
    copyText(text).then(
      () => setLabel(strings.copied),
      () => setLabel(strings.copyFailed),
    );
  return (
    <Button kind="secondary" onClick={() => void copy()}>
      {label}
    </Button>
  );
}

/** Only known messages reach the screen: the text of an unexpected error could contain private data. */
export const describeError = (error: unknown): string =>
  error instanceof StorageError ? strings.errors[error.reason] : strings.errors.unknown;
