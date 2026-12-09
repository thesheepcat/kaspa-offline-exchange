import type { NetworkId } from './htlc';

const BORSH_PORT: Record<NetworkId, number> = { mainnet: 17110, 'testnet-10': 17210, simnet: 17510 };

/** Turns user input into a complete wRPC URL, or returns null if it is not usable. */
export function normalizeNodeUrl(input: string, network: NetworkId): string | null {
  const text = input.trim();
  if (!text) return null;
  const explicit = /^(wss?):\/\//i.exec(text)?.[1]?.toLowerCase();
  if (!explicit && text.includes('://')) return null;
  let url: URL;
  try {
    url = new URL(explicit ? text : `ws://${text}`);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  const host = url.hostname;
  const isLocal =
    host === 'localhost' || host.endsWith('.local') || !host.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(host) || host.startsWith('[');
  // Read the port from the text: URL drops a scheme's default port (80, 443).
  const typedPort = /^(?:wss?:\/\/)?(?:\[[^\]]*\]|[^:/]+):(\d+)/i.exec(text)?.[1];
  const scheme = explicit ?? (isLocal || typedPort ? 'ws' : 'wss');
  const port = typedPort ?? (scheme === 'ws' ? String(BORSH_PORT[network]) : '');
  const path = url.pathname === '/' ? '' : url.pathname;
  return `${scheme}://${host}${port ? `:${port}` : ''}${path}`;
}
