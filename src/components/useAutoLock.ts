import { useEffect } from 'react';
import { LOCK_AFTER_MS } from '@/core/constants';

const ACTIVITY = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
const CHECK_EVERY_MS = 5_000;
const CLOCK_TOLERANCE_MS = 60_000; // small automatic corrections

/**
 * Locks after 15 minutes without activity. It compares times instead of using one long timer, because timers stop while
 * the app is in the background or the device sleeps. A clock that was set back also locks.
 */
export function useAutoLock(active: boolean, lock: () => void): void {
  useEffect(() => {
    if (!active) return;
    let last = Date.now();
    const isIdle = () => {
      const elapsed = Date.now() - last;
      return elapsed >= LOCK_AFTER_MS || elapsed < -CLOCK_TOLERANCE_MS;
    };
    const check = () => {
      if (isIdle()) lock();
    };
    // The first touch after a long sleep must lock, not count as activity.
    const onActivity = () => {
      if (isIdle()) lock();
      else last = Date.now();
    };
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener('visibilitychange', check);
    for (const name of ACTIVITY) window.addEventListener(name, onActivity, { capture: true, passive: true });
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      for (const name of ACTIVITY) window.removeEventListener(name, onActivity, { capture: true });
    };
  }, [active, lock]);
}
