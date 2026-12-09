import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { MeetingResultView } from '@/features/sell/MeetingResult';
import type { MeetingReason, MeetingResult } from '@/services/meetings';
import { strings } from '@/strings';

const t = strings.sell.verify;
const NOW = 1_700_000_000_000;
const html = (result: MeetingResult, hoursLeft: number) =>
  renderToStaticMarkup(createElement(MeetingResultView, { result, expiryMs: String(NOW + hoursLeft * 3_600_000), nowMs: NOW, onClose: () => undefined }));

it('allows the handover on the green screen, with the deadline', () => {
  const text = html({ color: 'green' }, 48);
  for (const part of [t.green, t.handOver, 'Collect the coins before', '✓', 'data-color="green"']) expect(text).toContain(part);
});

it('asks for confirmation on the amber screen before it allows the handover', () => {
  const text = html({ color: 'amber' }, 10);
  for (const part of ['You have only 10 h 0 min to get online.', t.amberConfirm, '⚠']) expect(text).toContain(part);
  expect(text).not.toContain(t.handOver);
});

it.each(Object.keys(t.reasons) as MeetingReason[])('forbids the handover on the red screen: %s', (reason) => {
  const text = html({ color: 'red', reason, saved: false }, 48);
  for (const part of [t.red, t.reasons[reason], '✗', 'data-color="red"']) expect(text).toContain(part);
  for (const part of [t.handOver, t.green, '✓', 'bg-emerald']) expect(text).not.toContain(part);
});
