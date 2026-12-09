import { useEffect, useRef, useState } from 'react';
import { dateTime, timeLeft } from '@/components/format';
import { Button } from '@/components/ui';
import type { MeetingResult } from '@/services/meetings';
import { strings } from '@/strings';

const t = strings.sell.verify;

const LOOK = {
  green: ['✓', 'bg-emerald-700'],
  amber: ['⚠', 'bg-amber-700'],
  red: ['✗', 'bg-red-700'],
} as const;

/** The full-screen result of section 8.4, with text and an icon besides the color. */
export function MeetingResultView({ result, expiryMs, nowMs, onClose }: { result: MeetingResult; expiryMs: string; nowMs: number; onClose: () => void }) {
  const [confirmed, setConfirmed] = useState(false);
  const { color } = result;
  const [icon, background] = LOOK[color];
  const screen = useRef<HTMLDivElement>(null);
  // On the screen itself and not on a button, so that a key pressed by accident cannot close it. Again when its content changes.
  useEffect(() => screen.current?.focus(), [color, confirmed]);
  useEffect(() => () => document.querySelector('h1')?.focus(), []);
  return (
    <div
      ref={screen}
      tabIndex={-1}
      role="alertdialog"
      aria-modal
      aria-labelledby="result-title"
      data-testid="result"
      data-color={color}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 overflow-auto p-6 text-center text-xl text-white ${background}`}
    >
      <p aria-hidden className="text-8xl font-bold">
        {icon}
      </p>
      <h1 id="result-title" className="text-3xl font-bold">
        {t[color]}
      </h1>
      {result.color === 'red' && (
        <>
          <p>{t.reasons[result.reason]}</p>
          {result.detail && <p className="text-sm">{result.detail}</p>}
          {result.saved && <p className="text-base">{t.saved}</p>}
        </>
      )}
      {color === 'amber' && <p>{t.onlyLeft(timeLeft(expiryMs, nowMs))}</p>}
      {color === 'amber' && !confirmed && (
        <Button kind="inverse" onClick={() => setConfirmed(true)}>
          {t.amberConfirm}
        </Button>
      )}
      {(color === 'green' || (color === 'amber' && confirmed)) && (
        <>
          <p>{t.handOver}</p>
          <p className="font-bold">{t.before(dateTime(expiryMs))}</p>
        </>
      )}
      <Button kind="inverse" onClick={onClose}>
        {t.close}
      </Button>
    </div>
  );
}
