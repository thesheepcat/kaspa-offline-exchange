import { useCallback, useEffect, useState } from 'react';
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { usePolling } from '@/components/hooks';
import { applyTheme } from '@/components/theme';
import { Notice } from '@/components/ui';
import { useAutoLock } from '@/components/useAutoLock';
import { Restore } from '@/features/backup/Restore';
import { NewBuy } from '@/features/buy/NewBuy';
import { RevealSecret } from '@/features/buy/RevealSecret';
import { Exchange } from '@/features/exchange/Exchange';
import { Home } from '@/features/home/Home';
import { PlatformCheck } from '@/features/platform-check/PlatformCheck';
import { NewSell } from '@/features/sell/NewSell';
import { VerifySecret } from '@/features/sell/VerifySecret';
import { Settings } from '@/features/settings/Settings';
import { Unlock } from '@/features/unlock/Unlock';
import { getSettings, lockApp, monitor, rpc, storage, vault } from '@/services/app';
import { loadWasm, type WasmStatus } from '@/services/wasm';
import { strings } from '@/strings';

const CHECK_ALL_MS = 120_000;
const checkAll = () => monitor.checkAll();

/** While the app is unlocked and visible: looks for news about every exchange. Closes the connection in the background. */
function Background() {
  usePolling(checkAll, CHECK_ALL_MS);
  useEffect(() => {
    const onChange = () => {
      if (document.hidden) rpc.disconnect();
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);
  return null;
}

function Main() {
  const { pathname } = useLocation();
  const [unlocked, setUnlocked] = useState(vault.status === 'unlocked');
  const [wasm, setWasm] = useState<WasmStatus | null>(null);
  const [stored, setStored] = useState<'loading' | 'ready' | 'failed'>('loading');
  useEffect(() => void loadWasm().then(setWasm), []);
  useEffect(() => {
    storage.open().then(
      () => {
        applyTheme(getSettings().theme);
        setStored('ready');
      },
      () => setStored('failed'),
    );
  }, []);

  // Locking unmounts every page below, and with them all decrypted data.
  const lock = useCallback(() => {
    lockApp();
    setUnlocked(false);
  }, []);
  useAutoLock(unlocked, lock);

  // Works without a password and with broken modules. It stays inside this component, so that auto-lock keeps running.
  if (pathname === '/platform-check') return <PlatformCheck />;
  if (stored === 'failed') {
    return (
      <div className="p-4">
        <Notice kind="error">{strings.storageFailed}</Notice>
      </div>
    );
  }
  if (!wasm || stored === 'loading') return <p className="p-4">{strings.working}</p>;
  if (!wasm.kaspa.ok) {
    return (
      <div className="p-4">
        <Notice kind="error">{strings.sdkFailed}</Notice>
      </div>
    );
  }
  if (!unlocked) return <Unlock onUnlocked={() => setUnlocked(true)} />;
  return (
    <>
      <Background />
      {!wasm.engine.ok && (
        <div className="mx-auto max-w-xl px-4 pt-4">
          <Notice kind="warning">{strings.engineFailed}</Notice>
        </div>
      )}
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/buy" element={<NewBuy />} />
        <Route path="/sell" element={<NewSell />} />
        <Route path="/exchange/:id/verify" element={<VerifySecret />} />
        <Route path="/exchange/:id/reveal" element={<RevealSecret />} />
        <Route path="/exchange/:id" element={<Exchange />} />
        <Route path="/restore" element={<Restore />} />
        <Route path="/settings" element={<Settings wasm={wasm} onLock={lock} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}

export function App() {
  return (
    <HashRouter>
      <Main />
    </HashRouter>
  );
}
