export class DeadlineError extends Error {
  constructor(ms: number) {
    super(`No answer within ${ms / 1000} seconds`);
    this.name = 'DeadlineError';
  }
}

/** Rejects after `ms`, whatever the work does. The work itself is not cancelled. */
export function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new DeadlineError(ms)), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

/**
 * Runs `start` up to `attempts` times and returns the first success. The next attempt starts when the previous
 * one fails, or after `staggerMs` without an answer. Rejects with the last error when every attempt fails.
 */
export function firstSuccess<T>(start: () => Promise<T>, attempts: number, staggerMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    let started = 0;
    let failed = 0;
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = () => {
      clearTimeout(timer);
      if (done || started >= attempts) return;
      started++;
      timer = setTimeout(next, staggerMs);
      start().then(
        (value) => {
          done = true;
          clearTimeout(timer);
          resolve(value);
        },
        (error: Error) => {
          failed++;
          if (failed === attempts) {
            clearTimeout(timer);
            reject(error);
          } else next();
        },
      );
    };
    next();
  });
}
