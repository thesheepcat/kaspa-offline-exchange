import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useExchange } from '@/components/hooks';
import { QrScanner } from '@/components/QrScanner';
import { Button, Notice, Page, TextArea } from '@/components/ui';
import { timeNow } from '@/core/sell';
import { canTrade, exchanges, meetings } from '@/services/app';
import type { MeetingResult } from '@/services/meetings';
import { strings } from '@/strings';
import { MeetingResultView } from './MeetingResult';

const t = strings.sell.verify;

/** The result as it is at this moment. It can only get worse than the one that was verified. */
function current(id: string, result: MeetingResult): MeetingResult {
  if (result.color === 'red') return result;
  const record = exchanges.get(id);
  const time = record?.role === 'sell' ? timeNow(record, Date.now()) : null;
  if (!time) return { color: 'red', reason: 'NOT_READY', saved: true };
  if (time.color === 'red') return { color: 'red', reason: time.reason, saved: true };
  return { color: result.color === 'amber' ? 'amber' : time.color };
}

/** Looks at the clock and the stored record every second, because the screen can stay open for a long time. */
function LiveResult({ id, expiryMs, result, onClose }: { id: string; expiryMs: string; result: MeetingResult; onClose: () => void }) {
  const [shown, setShown] = useState(() => ({ result: current(id, result), nowMs: Date.now() }));
  useEffect(() => {
    const timer = setInterval(() => setShown({ result: current(id, result), nowMs: Date.now() }), 1_000);
    return () => clearInterval(timer);
  }, [id, result]);
  return <MeetingResultView {...shown} expiryMs={expiryMs} onClose={onClose} />;
}

/** Section 8.4. Works offline. */
export function VerifySecret() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const exchange = useExchange(id);
  const [input, setInput] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<MeetingResult | null>(null);
  const [hasSecret, setHasSecret] = useState(false);
  useEffect(() => {
    let active = true;
    exchanges.getPrivate(id).then(
      ({ secret }) => active && setHasSecret(secret !== null),
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [id, result]);

  const verify = async (text: string | null) => {
    setScanning(false);
    setBusy(true);
    setResult(await meetings.verify(id, text));
    setBusy(false);
  };
  const close = () => {
    setResult(null);
    if (result?.color === 'red') return; // keep the text: a typing error in 24 words is easy to correct
    setInput('');
    void navigate(`/exchange/${id}`, { replace: true });
  };

  if (!canTrade() || exchange?.role !== 'sell' || !exchange.terms) {
    return (
      <Page back={`/exchange/${id}`} title={t.title}>
        <Notice kind="error">{t.reasons.NOT_READY}</Notice>
      </Page>
    );
  }
  return (
    <>
      {result && <LiveResult id={id} expiryMs={exchange.terms.expiryMs} result={result} onClose={close} />}
      <div inert={result !== null}>
        <Page back={`/exchange/${id}`} title={t.title} network={exchange.network}>
          <Notice kind="warning">{strings.sell.meetNever}</Notice>
          {hasSecret && (
            <>
              <p>{t.stored}</p>
              <Button disabled={busy} onClick={() => void verify(null)}>
                {t.checkStored}
              </Button>
            </>
          )}
          <p>{t.intro}</p>
          {scanning && <QrScanner onResult={(text) => void verify(text)} />}
          <Button kind={hasSecret ? 'secondary' : 'primary'} disabled={busy} onClick={() => setScanning(!scanning)}>
            {scanning ? strings.scanner.close : strings.scanner.scan}
          </Button>
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void verify(input);
            }}
          >
            <TextArea label={t.input} value={input} onChange={setInput} />
            <Button type="submit" kind="secondary" disabled={busy || !input.trim()}>
              {busy ? strings.working : t.check}
            </Button>
          </form>
        </Page>
      </div>
    </>
  );
}
