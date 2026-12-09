import type { NetworkId } from './htlc';

/** Section 10. The network is only the default for new exchanges. */
export interface Settings {
  schemaVersion: 1;
  network: NetworkId;
  connection: 'auto' | 'own';
  nodeAddress: Partial<Record<NetworkId, string>>; // as typed by the user, one for each network
  theme: 'light' | 'dark';
}

export const DEFAULT_SETTINGS: Settings = { schemaVersion: 1, network: 'testnet-10', connection: 'auto', nodeAddress: {}, theme: 'light' };

/** Settings hold no funds, so anything unusable simply falls back to its default. */
export function readSettings(value: Record<string, unknown> | null, enabled: readonly NetworkId[]): Settings {
  const addresses = (typeof value?.nodeAddress === 'object' && value.nodeAddress) || {};
  return {
    schemaVersion: 1,
    network: enabled.find((network) => network === value?.network) ?? DEFAULT_SETTINGS.network,
    connection: value?.connection === 'own' ? 'own' : 'auto',
    nodeAddress: Object.fromEntries(
      Object.entries(addresses).filter(([network, address]) => enabled.includes(network as NetworkId) && typeof address === 'string'),
    ),
    theme: value?.theme === 'dark' ? 'dark' : 'light',
  };
}
