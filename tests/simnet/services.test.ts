import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { contractPayload, createBuy } from '@/core/buy';
import { toHtlcTerms } from '@/core/contractText';
import { buildRedeemScript } from '@/core/htlc';
import { createSell, temporaryAddress, withContract, withPayout } from '@/core/sell';
import { DEFAULT_SETTINGS } from '@/core/settings';
import type { BuyRecord, SellRecord } from '@/core/types';
import { Exchanges } from '@/services/exchanges';
import { KaspaRpcService } from '@/services/kaspaRpc';
import { Meetings } from '@/services/meetings';
import { Monitor } from '@/services/monitor';
import { Redeems, Refunds } from '@/services/spends';
import { StorageService } from '@/services/storage';
import { Vault } from '@/services/vault';
import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { initSdk, loadEngine, MemoryDatabase } from '../helpers';
import { Simnet, SIMNET_URL } from './simnet';

const AMOUNT = 300_000_000n;
const newAddress = () => kaspa.Keypair.random().toAddress('simnet').toString();

let net: Simnet;
let exchanges: Exchanges;
let rpc: KaspaRpcService;
let monitor: Monitor;

beforeAll(async () => {
  initSdk();
  net = await Simnet.connect();
  await net.mine(1_300);
  const storage = new StorageService(new MemoryDatabase());
  const vault = new Vault(storage);
  await vault.create('correct horse');
  exchanges = new Exchanges(storage, vault, ['simnet']);
  rpc = new KaspaRpcService(() => ({ ...DEFAULT_SETTINGS, network: 'simnet', connection: 'own', nodeAddress: { simnet: SIMNET_URL } }));
  monitor = new Monitor(exchanges, rpc);
});
afterAll(async () => {
  rpc?.disconnect();
  await net?.rpc.disconnect();
});

/** A purchase made by the app's own code. Only the expiry can be changed, because the form allows no less than a day. */
async function purchase(expiryMs?: bigint, sellerAddress = newAddress()): Promise<{ id: string; script: string }> {
  const form = { sellerAddress, amount: '3', expiryDays: '1', description: '' };
  const { record, secrets } = createBuy(form, 'simnet', Date.now());
  const terms = { ...record.terms!, ...(expiryMs && { expiryMs: expiryMs.toString() }) };
  await exchanges.save(record.id, { ...record, state: 'AWAITING_FUNDS', backupConfirmed: true, terms }, secrets);
  return { id: record.id, script: buildRedeemScript(toHtlcTerms(terms)) };
}
const stateAfterCheck = async (id: string) => {
  await monitor.check(id);
  expect(monitor.snapshot().get(id)?.failure).toBeNull();
  return exchanges.get(id)!.state;
};

describe('a purchase through the services of the app', () => {
  it('detects the payment', async () => {
    const { id, script } = await purchase();
    expect(await stateAfterCheck(id)).toBe('AWAITING_FUNDS');
    await net.fund(script, AMOUNT);
    expect(await stateAfterCheck(id)).toBe('AWAITING_FUNDS');
    await net.mine(100);
    expect(await stateAfterCheck(id)).toBe('FUNDED');
  });

  it('refunds the contract and an extra payment', async () => {
    const refunds = new Refunds(exchanges, rpc, loadEngine());
    const expiry = (await net.pastMedianTime()) + 1_000n;
    const { id, script } = await purchase(expiry);
    await net.fund(script, AMOUNT);
    const extra = await net.fund(script, 200_000_000n);
    await net.mineUntilAfter(expiry);
    expect(await stateAfterCheck(id)).toBe('REFUND_AVAILABLE');

    const address = newAddress();
    expect(await refunds.send(id, await refunds.quote(id, address))).toEqual({ result: 'SENT' });
    expect(await stateAfterCheck(id)).toBe('REFUND_SUBMITTED');
    expect(await refunds.sendStored(id)).toEqual({ result: 'SENT' }); // the same transaction
    await net.mine(105);
    expect(await stateAfterCheck(id)).toBe('REFUNDED');
    expect(await refunds.sendExtra(id, await refunds.quote(id, address, extra))).toEqual({ result: 'SENT' });
  });
});

describe('a sale through the services of the app', () => {
  it('confirms the contract, verifies the secret and collects the coins', async () => {
    const { record, secrets } = createSell({ amount: '3', description: '' }, 'simnet', Date.now());
    const buyer = await purchase(undefined, temporaryAddress(record));
    await net.fund(buyer.script, AMOUNT);
    await net.mine(100);
    expect(await stateAfterCheck(buyer.id)).toBe('FUNDED');
    const payload = contractPayload(exchanges.get(buyer.id) as BuyRecord);
    const imported = withContract({ ...record, state: 'AWAITING_CONTRACT' }, payload, false, Date.now());
    await exchanges.save(record.id, imported, secrets);
    expect(await stateAfterCheck(record.id)).toBe('IMPORTED');
    await exchanges.modify(record.id, (current) => withPayout(current as SellRecord, newAddress()));
    await net.mine(6_000);
    expect(await stateAfterCheck(record.id)).toBe('READY');

    const validate = loadEngine();
    const { secretPhrase } = await exchanges.getPrivate(buyer.id);
    expect(await new Meetings(exchanges, validate).verify(record.id, secretPhrase)).toMatchObject({ color: 'amber' }); // one day
    expect(await new Redeems(exchanges, rpc, validate).sendStored(record.id)).toEqual({ result: 'SENT' });
    expect(await stateAfterCheck(record.id)).toBe('REDEEM_SUBMITTED');
    await net.mine(105);
    expect(await stateAfterCheck(record.id)).toBe('REDEEMED');
    expect(await stateAfterCheck(buyer.id)).toBe('REDEEMED');
  });
});
