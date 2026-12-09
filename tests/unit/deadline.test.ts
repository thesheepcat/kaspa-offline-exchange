import { expect, it } from 'vitest';
import { DeadlineError, firstSuccess, withDeadline } from '@/core/deadline';

it('passes results and errors through', async () => {
  await expect(withDeadline(Promise.resolve(1), 1000)).resolves.toBe(1);
  await expect(withDeadline(Promise.reject(new Error('x')), 1000)).rejects.toThrow('x');
});

it('gives up on work that never ends', async () => {
  await expect(withDeadline(new Promise(() => undefined), 10)).rejects.toBeInstanceOf(DeadlineError);
});

const never = () => new Promise<string>(() => undefined);

it('returns the first success without waiting for a stuck attempt', async () => {
  let calls = 0;
  const start = () => (++calls === 1 ? never() : Promise.resolve('second'));
  await expect(firstSuccess(start, 5, 10)).resolves.toBe('second');
  await new Promise((r) => setTimeout(r, 40));
  expect(calls).toBe(2); // nothing starts after a success
});

it('moves on at once when an attempt fails, and rejects after the last one', async () => {
  let calls = 0;
  const start = () => Promise.reject(new Error(`failure ${++calls}`));
  await expect(firstSuccess(start, 3, 60_000)).rejects.toThrow('failure 3');
  expect(calls).toBe(3);
});
