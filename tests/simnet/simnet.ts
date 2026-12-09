import { contractAddress } from '@/core/htlc';
import { withDeadline } from '@/core/deadline';
import { getUtxos } from '@/services/chain';
import type { ChainUtxo } from '@/core/funding';
import * as kaspa from '@/wasm/kaspa/kaspa.js';

export const SIMNET_URL = process.env.KOX_SIMNET ?? 'ws://127.0.0.1:27510';
const COINBASE_MATURITY = 1_000n;
const COMMAND = `No private test node at ${SIMNET_URL}. Start kaspad v2.1.0 as described in section 14 of the specification.`;

/** A connection to the private test network, with a miner that also pays for the contracts. */
export class Simnet {
  private readonly miner = kaspa.Keypair.random();
  private readonly minerAddress = this.miner.toAddress('simnet').toString();
  private constructor(readonly rpc: kaspa.RpcClient) {}

  static async connect(): Promise<Simnet> {
    const rpc = new kaspa.RpcClient({ url: SIMNET_URL, encoding: kaspa.Encoding.Borsh, networkId: 'simnet' });
    try {
      await withDeadline(rpc.connect({ blockAsyncConnect: true, timeoutDuration: 5_000, strategy: 'fallback' }), 8_000);
    } catch {
      throw new Error(COMMAND);
    }
    // These tests mine and spend, so refuse anything but the private network.
    const info = await rpc.getServerInfo();
    if (String(info.networkId) !== 'simnet') throw new Error(`${SIMNET_URL} is on ${info.networkId}, not simnet`);
    if (!info.hasUtxoIndex) throw new Error('The node needs --utxoindex');
    return new Simnet(rpc);
  }

  async mine(blocks: number): Promise<void> {
    for (let i = 0; i < blocks; i++) {
      const { block } = await this.rpc.getBlockTemplate({ payAddress: this.minerAddress, extraData: '' });
      const { report } = await this.rpc.submitBlock({ block, allowNonDAABlocks: true });
      if (report.type !== 'success') throw new Error(`Block rejected: ${report.reason}`);
    }
  }

  async pastMedianTime(): Promise<bigint> {
    return (await this.rpc.getBlockDagInfo()).pastMedianTime;
  }

  async mineUntilAfter(timeMs: bigint): Promise<void> {
    for (let i = 0; i < 400; i++) {
      if ((await this.pastMedianTime()) > timeMs) return;
      await this.mine(10);
    }
    throw new Error('The past median time does not advance');
  }

  /** Pays `amount` to the contract from mined coins and returns the new UTXO. */
  fund = (redeemScript: string, amount: bigint): Promise<ChainUtxo> => this.pay(contractAddress(redeemScript, 'simnet'), amount);

  async pay(address: string, amount: bigint): Promise<ChainUtxo> {
    const { virtualDaaScore } = await this.rpc.getBlockDagInfo();
    const { entries } = await this.rpc.getUtxosByAddresses([this.minerAddress]);
    const mature = entries.filter((e) => e.blockDaaScore + COINBASE_MATURITY + 10n < virtualDaaScore).slice(0, 20);
    const { transactions } = await kaspa.createTransactions({
      entries: mature,
      outputs: [{ address, amount }],
      changeAddress: this.minerAddress,
      priorityFee: 1_000_000n,
      networkId: 'simnet',
    });
    for (const transaction of transactions) {
      transaction.sign([this.miner.privateKey]);
      await transaction.submit(this.rpc);
    }
    await this.mine(5);
    const utxo = (await getUtxos(this.rpc, address)).find((entry) => entry.amount === amount);
    if (!utxo) throw new Error('The payment did not arrive');
    return utxo;
  }
}
