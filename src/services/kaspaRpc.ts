import { firstSuccess, withDeadline } from '@/core/deadline';
import type { NetworkId } from '@/core/htlc';
import { normalizeNodeUrl } from '@/core/nodeUrl';
import type { Settings } from '@/core/settings';
import type { ChainView } from '@/core/states';
import type { ExchangeRecord } from '@/core/types';
import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { readChainView, requireUsableNode } from './chain';

export interface NodeInfo {
  url: string;
  serverVersion: string;
  networkId: string;
  isSynced: boolean;
  hasUtxoIndex: boolean;
  virtualDaaScore: bigint;
}

// The SDK's timeout does not cover the resolver request, and some public resolver hosts need 20 seconds to fail.
// Each client picks a random host, so a slow one is overtaken by the next attempt.
const RESOLVER_ATTEMPTS = 8;
const RESOLVER_STAGGER_MS = 2_000;
const DEADLINE_MS = 15_000;

const createClient = (networkId: NetworkId, url: string | null) =>
  new kaspa.RpcClient(
    url === null ? { resolver: new kaspa.Resolver(), networkId } : { url, encoding: kaspa.Encoding.Borsh, networkId },
  );

// Not awaited: it may wait for a connection attempt that was just abandoned.
const close = (rpc: kaspa.RpcClient) => void rpc.disconnect().catch(() => undefined);

/** Connects to one node and runs `prepare`. Closes the connection unless `keep` agrees to take it over. */
async function attempt<T>(networkId: NetworkId, url: string | null, prepare: (rpc: kaspa.RpcClient) => Promise<T>, keep: () => boolean) {
  const rpc = createClient(networkId, url);
  let kept = false;
  try {
    const connectAndPrepare = async () => {
      await rpc.connect({ blockAsyncConnect: true, timeoutDuration: 10_000, strategy: 'fallback' });
      return prepare(rpc);
    };
    const result = await withDeadline(connectAndPrepare(), DEADLINE_MS);
    kept = keep();
    return { rpc, result };
  } finally {
    if (!kept) close(rpc);
  }
}

const connectAny = <T>(url: string | null, start: () => Promise<T>) =>
  url === null ? firstSuccess(start, RESOLVER_ATTEMPTS, RESOLVER_STAGGER_MS) : start();

/** Connects, reads the server info and disconnects. Pass `null` as the URL to use the public resolver. */
export async function testConnection(networkId: NetworkId, url: string | null): Promise<NodeInfo> {
  const readInfo = async (rpc: kaspa.RpcClient): Promise<NodeInfo> => {
    const info = await rpc.getServerInfo();
    return {
      url: rpc.url ?? '',
      serverVersion: info.serverVersion,
      networkId: String(info.networkId),
      isSynced: info.isSynced,
      hasUtxoIndex: info.hasUtxoIndex,
      virtualDaaScore: info.virtualDaaScore,
    };
  };
  return (await connectAny(url, () => attempt(networkId, url, readInfo, () => false))).result;
}

/** What the app needs from a node. Tests use their own implementation. */
export interface KaspaNode {
  readView(exchange: ExchangeRecord): Promise<ChainView>;
  /** The priority fee rate in sompi per gram. */
  feeRate(network: NetworkId): Promise<number>;
  submit(network: NetworkId, signedTx: string): Promise<void>;
}

export class NoNodeAddressError extends Error {}
export type ConnectionStatus = 'offline' | 'connecting' | 'online';

interface Connection {
  url: string | null;
  client: Promise<kaspa.RpcClient>;
  isOnline: boolean;
}

/**
 * All node access of the app. It connects when a feature needs it and stays open until `disconnect()`. Each network has
 * its own connection, so that a check on one never interrupts a transaction on another.
 */
export class KaspaRpcService implements KaspaNode {
  private readonly connections = new Map<NetworkId, Connection>();
  private readonly listeners = new Set<() => void>();

  constructor(private readonly settings: () => Settings) {}

  status = (network: NetworkId): ConnectionStatus => {
    const connection = this.connections.get(network);
    if (!connection) return 'offline';
    return connection.isOnline ? 'online' : 'connecting';
  };
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private notify = () => this.listeners.forEach((listener) => listener());

  private nodeUrl(network: NetworkId): string | null {
    const { connection, nodeAddress } = this.settings();
    if (connection === 'auto') return null;
    const url = normalizeNodeUrl(nodeAddress[network] ?? '', network);
    if (!url) throw new NoNodeAddressError();
    return url;
  }

  private connect(network: NetworkId): Connection {
    const url = this.nodeUrl(network);
    const existing = this.connections.get(network);
    if (existing?.url === url) return existing;
    if (existing) this.close(network, existing);
    const isCurrent = () => this.connections.get(network) === connection;
    let taken = false;
    // A slower attempt that also succeeds, or one that ends after disconnect(), is closed again.
    const keep = () => {
      if (taken || !isCurrent()) return false;
      return (taken = true);
    };
    const client = Promise.resolve()
      .then(() => connectAny(url, () => attempt(network, url, (rpc) => requireUsableNode(rpc, network), keep)))
      .then(({ rpc }) => {
        if (!isCurrent()) throw new Error('Disconnected');
        connection.isOnline = true;
        this.notify();
        return rpc;
      });
    const connection: Connection = { url, client, isOnline: false };
    this.connections.set(network, connection);
    this.notify();
    client.catch(() => this.close(network, connection));
    return connection;
  }

  private close(network: NetworkId, connection: Connection): void {
    if (this.connections.get(network) !== connection) return;
    this.connections.delete(network);
    connection.client.then(close, () => undefined);
    this.notify();
  }

  /** Closes the connection to one network, or all of them. */
  disconnect(only?: NetworkId): void {
    for (const [network, connection] of [...this.connections]) {
      if (only === undefined || network === only) this.close(network, connection);
    }
  }

  private async use<T>(network: NetworkId, work: (rpc: kaspa.RpcClient) => Promise<T>): Promise<T> {
    const connection = this.connect(network);
    const rpc = await connection.client;
    try {
      return await withDeadline(work(rpc), DEADLINE_MS);
    } catch (error) {
      // An error text from the node leaves the connection usable. Anything else starts again with a new one.
      if (!String(error).includes('RPC Server (remote error)')) this.close(network, connection);
      throw error;
    }
  }

  readView = (exchange: ExchangeRecord) => this.use(exchange.network, (rpc) => readChainView(rpc, exchange));

  feeRate = (network: NetworkId) =>
    this.use(network, async (rpc) => (await rpc.getFeeEstimate()).estimate.priorityBucket.feerate);

  submit = (network: NetworkId, signedTx: string) =>
    this.use(network, async (rpc) => {
      await rpc.submitTransaction({ transaction: kaspa.Transaction.deserializeFromSafeJSON(signedTx), allowOrphan: false });
    });
}
