import { toHtlcTerms } from '@/core/contractText';
import type { ChainUtxo } from '@/core/funding';
import { buildRedeemScript, contractAddress, type NetworkId } from '@/core/htlc';
import type { ChainView } from '@/core/states';
import type { ExchangeRecord } from '@/core/types';
import type { RpcClient } from '@/wasm/kaspa/kaspa.js';

export class NodeUnusableError extends Error {
  constructor(readonly reason: 'WRONG_NETWORK' | 'NOT_SYNCED' | 'NO_UTXO_INDEX') {
    super(reason);
  }
}

/** Section 10.2. The private test network is never "synced", because nobody else mines on it. */
export async function requireUsableNode(rpc: RpcClient, network: NetworkId): Promise<void> {
  const info = await rpc.getServerInfo();
  if (String(info.networkId) !== network) throw new NodeUnusableError('WRONG_NETWORK');
  if (!info.isSynced && network !== 'simnet') throw new NodeUnusableError('NOT_SYNCED');
  if (!info.hasUtxoIndex) throw new NodeUnusableError('NO_UTXO_INDEX');
}

export async function getUtxos(rpc: RpcClient, address: string): Promise<ChainUtxo[]> {
  const { entries } = await rpc.getUtxosByAddresses([address]);
  return entries.map((entry) => ({
    transactionId: entry.outpoint.transactionId,
    index: entry.outpoint.index,
    amount: entry.amount,
    blockDaaScore: entry.blockDaaScore,
    isCoinbase: entry.isCoinbase,
  }));
}

async function isInMempool(rpc: RpcClient, transactionId: string): Promise<boolean> {
  try {
    await rpc.getMempoolEntry({ transactionId, includeOrphanPool: false, filterTransactionPool: false });
    return true;
  } catch (error) {
    if (String(error).includes(`Transaction ${transactionId} not found`)) return false;
    throw error; // a failed request says nothing about the transaction
  }
}

/** Reads everything that `updateBuy()` and `updateSell()` need. Any failed request rejects the whole view. */
export async function readChainView(
  rpc: RpcClient,
  exchange: Pick<ExchangeRecord, 'network' | 'terms' | 'destination' | 'submittedTxId'>,
): Promise<ChainView> {
  const { network, terms, destination, submittedTxId } = exchange;
  if (!terms) throw new Error('The exchange has no contract yet');
  const nodeUrl = rpc.url ?? '';
  await requireUsableNode(rpc, network);
  // The order matters, see ChainView. The time comes last, so that "not expired" also held when the UTXOs were read.
  const ownTxInMempool = submittedTxId !== null && (await isInMempool(rpc, submittedTxId));
  const contractUtxos = await getUtxos(rpc, contractAddress(buildRedeemScript(toHtlcTerms(terms)), network));
  const received = submittedTxId && destination ? await getUtxos(rpc, destination) : [];
  const dag = await rpc.getBlockDagInfo();
  // The SDK can reconnect to another public node by itself. Answers of two nodes must not be mixed.
  if ((rpc.url ?? '') !== nodeUrl) throw new Error('The node changed during the check');
  return {
    check: {
      nodeUrl,
      deviceTimeMs: Date.now(),
      pastMedianTimeMs: dag.pastMedianTime.toString(),
      virtualDaaScore: dag.virtualDaaScore.toString(),
    },
    contractUtxos,
    ownOutput: received.find((utxo) => utxo.transactionId === submittedTxId) ?? null,
    ownTxInMempool,
  };
}
