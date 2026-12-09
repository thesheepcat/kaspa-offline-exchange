import type { ChainView, Notice } from '@/core/states';
import { updateBuy, updateSell } from '@/core/states';
import type { ExchangeRecord } from '@/core/types';
import { NodeUnusableError } from './chain';
import type { Exchanges } from './exchanges';
import { NoNodeAddressError, type KaspaNode } from './kaspaRpc';
import { StorageError } from './storage';

export type CheckFailure = NodeUnusableError['reason'] | 'NO_ADDRESS' | 'NO_CONNECTION' | 'NOT_SAVED';

export interface CheckResult {
  /** The last successful answer. */
  view: ChainView | null;
  notice: Notice | null;
  /** Why the latest check failed, or null if it succeeded. */
  failure: CheckFailure | null;
}

const describe = (error: unknown): CheckFailure => {
  if (error instanceof NodeUnusableError) return error.reason;
  if (error instanceof StorageError) return 'NOT_SAVED';
  return error instanceof NoNodeAddressError ? 'NO_ADDRESS' : 'NO_CONNECTION';
};

const isChecked = ({ terms, state }: ExchangeRecord) => terms !== null && state !== 'DRAFT';

/** Runs online checks and stores the new states. A failed check changes nothing. */
export class Monitor {
  private results: ReadonlyMap<string, CheckResult> = new Map();
  private readonly running = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly exchanges: Exchanges,
    private readonly node: KaspaNode,
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  snapshot = () => this.results;

  private publish(id: string, change: Partial<CheckResult>): void {
    const previous = this.results.get(id) ?? { view: null, notice: null, failure: null };
    this.results = new Map(this.results).set(id, { ...previous, ...change });
    this.listeners.forEach((listener) => listener());
  }

  /** Never rejects. A second call while a check is running waits for the same one. */
  check(id: string): Promise<void> {
    let task = this.running.get(id);
    if (!task) {
      task = this.run(id).finally(() => this.running.delete(id));
      this.running.set(id, task);
    }
    return task;
  }

  /** Includes cancelled and finished exchanges, because coins can still arrive at their address. */
  async checkAll(): Promise<void> {
    for (const exchange of this.exchanges.list().exchanges.filter(isChecked)) await this.check(exchange.id);
  }

  private async run(id: string): Promise<void> {
    try {
      const asked = this.exchanges.get(id);
      if (!asked || !isChecked(asked)) return;
      const view = await this.node.readView(asked);
      const hasVerifiedSecret = asked.role === 'sell' && (await this.exchanges.getPrivate(id)).signedTx !== null;
      let notice: Notice | null = null;
      await this.exchanges.modify(id, (current) => {
        // The user did something during the check: its answer belongs to the old question.
        if (current.submittedTxId !== asked.submittedTxId || current.destination !== asked.destination) return current;
        const update = current.role === 'buy' ? updateBuy(current, view) : updateSell(current, view, hasVerifiedSecret);
        notice = update.notice;
        return update.record;
      });
      this.publish(id, { view, notice, failure: null });
    } catch (error) {
      this.publish(id, { failure: describe(error) });
    }
  }
}
