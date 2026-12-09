import { useCallback, useState } from 'react';
import { useParams } from 'react-router';
import { useExchange, useNow } from '@/components/hooks';
import { PasswordPrompt } from '@/components/PasswordPrompt';
import { QrCode } from '@/components/QrCode';
import { Button, Checkbox, CopyButton, LongText, Notice, Page, Section } from '@/components/ui';
import { useAutoHide } from '@/components/useAutoHide';
import { AMBER_MIN_TIME_LEFT_MS } from '@/core/constants';
import { encodeSecret } from '@/core/secret';
import { afterBuyAction } from '@/core/states';
import { canTrade, exchanges, vault } from '@/services/app';
import { strings } from '@/strings';
import { modifyBuy } from './modifyBuy';

const t = strings.buy.reveal;

function Secret({ text, words, onHide }: { text: string; words: string[]; onHide: () => void }) {
  return (
    <>
      <Notice kind="warning">{t.wait}</Notice>
      <p>{t.scan}</p>
      <QrCode text={text} label={t.scan} />
      <Button onClick={onHide}>{t.hide}</Button>
      <p className="text-sm">{t.hides}</p>
      <Section title={t.text}>
        <LongText testId="secret" text={text} />
        <CopyButton text={text} />
      </Section>
      <Section title={t.words}>
        <p className="font-semibold">{t.wordsLabel}</p>
        <ol data-testid="words" className="grid list-inside list-decimal grid-cols-2 gap-x-4 gap-y-1 font-mono select-text sm:grid-cols-3">
          {words.map((word, index) => (
            <li key={index}>{word}</li>
          ))}
        </ol>
      </Section>
    </>
  );
}

/** Section 8.5. Works offline. */
export function RevealSecret() {
  const { id = '' } = useParams();
  const exchange = useExchange(id);
  const now = useNow();
  const [present, setPresent] = useState(false);
  const [secret, setSecret] = useState<{ text: string; words: string[] } | null>(null);
  const hide = useCallback(() => {
    setSecret(null);
    setPresent(false);
  }, []);
  useAutoHide(secret !== null, hide);

  const reveal = async (password: string) => {
    if (!(await vault.verifyPassword(password))) return strings.password.wrong;
    const { secret: hex, secretPhrase } = await exchanges.getPrivate(id);
    if (!hex || !secretPhrase) throw new Error('The secret is missing');
    // Stored first: if this fails, the secret stays hidden.
    await modifyBuy(id, (current) => ({ ...current, state: afterBuyAction(current.state, 'revealSecret') }));
    if (!document.hidden) setSecret({ text: encodeSecret(hex), words: secretPhrase.split(' ') });
    return null;
  };

  const allowed = canTrade() && exchange?.role === 'buy' && (exchange.state === 'FUNDED' || exchange.state === 'SECRET_REVEALED');
  return (
    <Page back={`/exchange/${id}`} title={t.title} network={exchange?.network}>
      {secret ? (
        <Secret {...secret} onHide={hide} />
      ) : allowed ? (
        <>
          <Notice kind="warning">{t.warning}</Notice>
          {Number(exchange.terms!.expiryMs) - now < AMBER_MIN_TIME_LEFT_MS && <Notice kind="warning">{strings.buy.tooLate}</Notice>}
          <Checkbox label={t.confirm} checked={present} onChange={setPresent} />
          <PasswordPrompt action={t.show} disabled={!present} onSubmit={reveal} />
        </>
      ) : (
        <Notice kind="error">{t.notAvailable}</Notice>
      )}
    </Page>
  );
}
