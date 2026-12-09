import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { exchanges, monitor, rpc, storage } from '@/services/app';
import type { NetworkId } from '@/core/htlc';
import type { CheckResult } from '@/services/monitor';
import type { ExchangeRecord } from '@/core/types';

/** Renders again after every write, so that pages always show what is stored. */
export const useStoredData = (): unknown => useSyncExternalStore(storage.subscribe, storage.snapshot);

export function useExchange(id: string): ExchangeRecord | null {
  useStoredData();
  return exchanges.get(id);
}

export const useConnection = (network: NetworkId) => useSyncExternalStore(rpc.subscribe, () => rpc.status(network));

const NOT_CHECKED: CheckResult = { view: null, notice: null, failure: null };
/** The result of the latest online check since the app started. */
export const useCheckResult = (id: string): CheckResult => useSyncExternalStore(monitor.subscribe, monitor.snapshot).get(id) ?? NOT_CHECKED;

/** The device time, for countdowns. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Runs `task` now and again `intervalMs` after it ends, only while the app is visible. `task` must not change on every render. */
export function usePolling(task: () => Promise<void>, intervalMs: number): void {
  useEffect(() => {
    let stopped = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = async () => {
      clearTimeout(timer);
      if (stopped || running || document.hidden) return;
      running = true;
      await task().catch(() => undefined);
      running = false;
      if (!stopped) timer = setTimeout(() => void run(), intervalMs);
    };
    const onChange = () => void run();
    void run();
    document.addEventListener('visibilitychange', onChange);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onChange);
    };
  }, [task, intervalMs]);
}

/** Runs one action at a time and keeps its error for the screen. */
export function useAction(describe: (error: unknown) => string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    (action: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      void action()
        .catch((cause: unknown) => setError(describe(cause)))
        .finally(() => setBusy(false));
    },
    [describe],
  );
  return { busy, error, run };
}
