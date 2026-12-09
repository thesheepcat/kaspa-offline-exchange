import { formatKas } from '@/core/amount';
import { DAY_MS, HOUR_MS } from '@/core/constants';
import { strings } from '@/strings';

export const kas = (sompi: bigint | string): string => `${formatKas(BigInt(sompi))} KAS`;

export const dateTime = (ms: number | string): string => new Date(Number(ms)).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/** Rounded down, so that it never promises more time than there is. */
export function timeLeft(expiryMs: string, nowMs: number): string {
  const left = Number(expiryMs) - nowMs;
  if (left <= 0) return strings.time.expired;
  const [days, hours, minutes] = [Math.floor(left / DAY_MS), Math.floor((left % DAY_MS) / HOUR_MS), Math.floor((left % HOUR_MS) / 60_000)];
  if (days > 0) return `${days} d ${hours} h`;
  return hours > 0 ? `${hours} h ${minutes} min` : `${minutes} min`;
}
