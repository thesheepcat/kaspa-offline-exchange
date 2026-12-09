import { useEffect, useState, type ReactNode } from 'react';
import { PageHeading } from '@/components/PageHeading';
import { QrCode } from '@/components/QrCode';
import { QrScanner } from '@/components/QrScanner';
import { normalizeNodeUrl } from '@/core/nodeUrl';
import { engineSelfTest, sdkSelfTest } from '@/core/selfTest';
import { testConnection } from '@/services/kaspaRpc';
import { loadWasm, validateTransaction, type ModuleStatus } from '@/services/wasm';
import { copyText } from '@/services/platform';
import { strings } from '@/strings';
import { Link } from 'react-router';

const t = strings.platformCheck;
const NETWORK = 'testnet-10';
const SAMPLE_QR = 'KOX platform check';

type Check = { state: 'pending' | 'running' | 'pass' | 'fail'; detail?: string };
type CheckName = 'kaspa' | 'engine' | 'resolver' | 'ownNode' | 'camera';

const ICON = { pending: '○', running: '…', pass: '✓', fail: '✗' } as const;
const COLOR = {
  pending: 'text-slate-600 dark:text-slate-400',
  running: 'text-slate-600 dark:text-slate-400',
  pass: 'text-emerald-700 dark:text-emerald-400',
  fail: 'text-red-700 dark:text-red-400',
} as const;
const BUTTON = 'min-h-11 rounded-lg bg-teal-700 px-4 py-2 font-medium text-white disabled:opacity-50';

function Card({ name, check, children }: { name: CheckName; check: Check; children?: ReactNode }) {
  return (
    <section data-testid={name} data-state={check.state} className="space-y-3 rounded-xl border border-slate-300 p-4 dark:border-slate-700">
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="font-semibold">{t[name]}</h2>
        <span className={COLOR[check.state]}>
          <span aria-hidden>{ICON[check.state]}</span> {t[check.state]}
        </span>
      </div>
      {check.detail && <p className="text-sm break-words whitespace-pre-wrap">{check.detail}</p>}
      {children}
    </section>
  );
}

export function PlatformCheck() {
  const [checks, setChecks] = useState<Record<CheckName, Check>>({
    kaspa: { state: 'running' },
    engine: { state: 'running' },
    resolver: { state: 'pending' },
    ownNode: { state: 'pending' },
    camera: { state: 'pending' },
  });
  const [node, setNode] = useState('');
  const [scanning, setScanning] = useState(false);
  const [copyState, setCopyState] = useState<string>(t.copy);
  const update = (name: CheckName, check: Check) => setChecks((all) => ({ ...all, [name]: check }));

  useEffect(() => {
    void loadWasm().then((status) => {
      const report = (name: 'kaspa' | 'engine', { ok, detail }: ModuleStatus, selfTest: () => void) => {
        if (!ok) return update(name, { state: 'fail', detail });
        try {
          selfTest();
          update(name, { state: 'pass', detail: `${detail}, ${t.selfTestPassed}` });
        } catch (error) {
          update(name, { state: 'fail', detail: error instanceof Error ? error.message : String(error) });
        }
      };
      report('kaspa', status.kaspa, sdkSelfTest);
      report('engine', status.engine, () => engineSelfTest(validateTransaction));
    });
  }, []);

  const url = normalizeNodeUrl(node, NETWORK);
  const sdkReady = checks.kaspa.state === 'pass';

  const connect = async (name: 'resolver' | 'ownNode', target: string | null) => {
    update(name, { state: 'running' });
    try {
      const info = await testConnection(NETWORK, target);
      const lines = [
        info.url,
        `kaspad ${info.serverVersion}, ${info.networkId}`,
        `synced: ${info.isSynced}, UTXO index: ${info.hasUtxoIndex}, DAA score: ${info.virtualDaaScore}`,
      ];
      const rightNetwork = info.networkId === NETWORK;
      if (!rightNetwork) lines.push(t.wrongNetwork);
      update(name, { state: rightNetwork ? 'pass' : 'fail', detail: lines.join('\n') });
    } catch (error) {
      update(name, { state: 'fail', detail: error instanceof Error ? error.message : String(error) });
    }
  };

  const report = [
    `${strings.appName} ${__APP_VERSION__}`,
    navigator.userAgent,
    location.origin,
    ...(Object.keys(checks) as CheckName[]).map((name) => {
      const { state, detail } = checks[name];
      return `${t[name]}: ${t[state]}${detail ? ` - ${detail.replaceAll('\n', ' | ')}` : ''}`;
    }),
  ].join('\n');

  const copy = () =>
    copyText(report).then(
      () => setCopyState(t.copied),
      () => setCopyState(t.copyFailed),
    );

  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <header className="space-y-2">
        <Link to="/" className="inline-block py-2 underline">
          {strings.back}
        </Link>
        <p className="block w-fit rounded bg-amber-300 px-2 py-0.5 text-sm font-semibold text-black">{strings.networks[NETWORK]}</p>
        <PageHeading title={t.title} />
        <p>{t.intro}</p>
      </header>

      <Card name="kaspa" check={checks.kaspa} />
      <Card name="engine" check={checks.engine} />

      <Card name="resolver" check={checks.resolver}>
        <button className={BUTTON} disabled={!sdkReady || checks.resolver.state === 'running'} onClick={() => void connect('resolver', null)}>
          {t.test}
        </button>
      </Card>

      <Card name="ownNode" check={checks.ownNode}>
        <label className="block space-y-1">
          <span className="text-sm">{t.nodeLabel}</span>
          <input
            className="min-h-11 w-full rounded-lg border border-slate-500 bg-transparent px-3"
            value={node}
            onChange={(event) => setNode(event.target.value)}
            placeholder={t.nodePlaceholder}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
          />
        </label>
        {node && <p className="text-sm break-all">{url ? `${t.connectsTo} ${url}` : t.nodeInvalid}</p>}
        <button className={BUTTON} disabled={!sdkReady || !url || checks.ownNode.state === 'running'} onClick={() => void connect('ownNode', url)}>
          {t.test}
        </button>
      </Card>

      <Card name="camera" check={checks.camera}>
        {scanning && (
          <QrScanner
            onResult={(text) => {
              setScanning(false);
              update('camera', { state: 'pass', detail: `${t.scanned}: ${text}` });
            }}
            onError={(detail) => update('camera', { state: 'fail', detail })}
          />
        )}
        <button
          className={BUTTON}
          onClick={() => {
            if (!scanning) update('camera', { state: 'running' });
            else if (checks.camera.state === 'running') update('camera', { state: 'pending' });
            setScanning(!scanning);
          }}
        >
          {scanning ? t.close : t.scan}
        </button>
        <p className="text-sm">{t.sampleQr}</p>
        <QrCode text={SAMPLE_QR} label={SAMPLE_QR} />
      </Card>

      <section className="space-y-3">
        <h2 className="font-semibold">{t.report}</h2>
        <pre className="rounded-lg bg-slate-200 p-3 text-xs break-words whitespace-pre-wrap select-text dark:bg-slate-800">{report}</pre>
        <button className={BUTTON} onClick={() => void copy()}>
          {copyState}
        </button>
      </section>
    </main>
  );
}
