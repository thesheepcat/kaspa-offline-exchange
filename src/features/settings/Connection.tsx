import { useState, type FormEvent } from 'react';
import { Button, describeError, Field, Notice, Radio, Section } from '@/components/ui';
import { useAction } from '@/components/hooks';
import { ENABLED_NETWORKS } from '@/config';
import type { NetworkId } from '@/core/htlc';
import { normalizeNodeUrl } from '@/core/nodeUrl';
import type { Settings } from '@/core/settings';
import { getSettings, monitor, rpc, saveSettings } from '@/services/app';
import { testConnection } from '@/services/kaspaRpc';
import { strings } from '@/strings';

const t = strings.settings;
type Result = { kind: 'success' | 'error'; text: string } | null;

async function tryNode(network: NetworkId, url: string | null): Promise<Result> {
  const { failures } = strings.check;
  try {
    const info = await testConnection(network, url);
    if (info.networkId !== network) return { kind: 'error', text: failures.WRONG_NETWORK };
    if (!info.isSynced && network !== 'simnet') return { kind: 'error', text: failures.NOT_SYNCED };
    if (!info.hasUtxoIndex) return { kind: 'error', text: failures.NO_UTXO_INDEX };
    return { kind: 'success', text: `${t.nodeWorks} ${info.url}, kaspad ${info.serverVersion}` };
  } catch {
    return { kind: 'error', text: t.nodeFailed };
  }
}

export function Connection() {
  const [draft, setDraft] = useState<Settings>(getSettings);
  const [result, setResult] = useState<Result>(null);
  const { busy, error, run } = useAction(describeError);
  const { network, connection, nodeAddress } = draft;
  const address = nodeAddress[network] ?? '';
  const url = normalizeNodeUrl(address, network);
  const usable = connection === 'auto' || url !== null;

  const change = (part: Partial<Settings>) => {
    setDraft({ ...draft, ...part });
    setResult(null);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    run(async () => {
      await saveSettings({ network, connection, nodeAddress });
      setResult({ kind: 'success', text: t.saved });
      rpc.disconnect();
      void monitor.checkAll();
    });
  };
  const test = () =>
    run(async () => {
      setResult(null);
      setResult(await tryNode(network, connection === 'auto' ? null : url));
    });

  return (
    <Section title={t.connection}>
      <form className="space-y-3" onSubmit={save}>
        {ENABLED_NETWORKS.length > 1 && (
          <label className="block space-y-1">
            <span className="text-sm">{t.network}</span>
            <select
              className="min-h-11 w-full rounded-lg border border-slate-500 bg-transparent px-3 dark:bg-slate-950"
              value={network}
              disabled={busy}
              onChange={(event) => change({ network: event.target.value as NetworkId })}
            >
              {ENABLED_NETWORKS.map((id) => (
                <option key={id} value={id}>
                  {strings.networks[id]}
                </option>
              ))}
            </select>
          </label>
        )}
        {network === 'mainnet' && <Notice kind="warning">{t.realKas}</Notice>}
        {(['auto', 'own'] as const).map((value) => (
          <Radio key={value} name="connection" label={t[value]} checked={connection === value} disabled={busy} onChoose={() => change({ connection: value })} />
        ))}
        {connection === 'own' && (
          <>
            <Field
              label={strings.platformCheck.nodeLabel}
              placeholder={strings.platformCheck.nodePlaceholder}
              inputMode="url"
              value={address}
              disabled={busy}
              onChange={(event) => change({ nodeAddress: { ...nodeAddress, [network]: event.target.value } })}
            />
            {address && <p className="text-sm break-all">{url ? `${strings.platformCheck.connectsTo} ${url}` : strings.platformCheck.nodeInvalid}</p>}
            <p className="text-sm">{t.nodeHint}</p>
          </>
        )}
        {error && <Notice kind="error">{error}</Notice>}
        {result && <Notice kind={result.kind}>{result.text}</Notice>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy || !usable}>
            {t.save}
          </Button>
          <Button kind="secondary" disabled={busy || !usable} onClick={test}>
            {busy ? strings.working : strings.platformCheck.test}
          </Button>
        </div>
      </form>
    </Section>
  );
}
