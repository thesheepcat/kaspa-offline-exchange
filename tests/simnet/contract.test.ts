import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { estimateRedeemFee } from '@/core/fees';
import { toStoredUtxo, type ChainUtxo } from '@/core/funding';
import { buildRedeemScript, buildSignedSpend, minimumFee, type HtlcTerms, type SpendPath } from '@/core/htlc';
import { classifyNodeError } from '@/core/nodeErrors';
import { createSecret } from '@/core/secret';
import { updateBuy, updateSell } from '@/core/states';
import type { ValidateTransaction } from '@/core/types';
import { getUtxos, readChainView } from '@/services/chain';
import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { buyRecord, initSdk, loadEngine, sellRecord } from '../helpers';
import { Simnet } from './simnet';

const AMOUNT = 300_000_000n;
const DAY = 86_400_000;

let net: Simnet;
let validate: ValidateTransaction;

beforeAll(async () => {
  initSdk();
  validate = loadEngine();
  net = await Simnet.connect();
  await net.mine(1_300);
});
afterAll(() => net?.rpc.disconnect());

const expectEngine = (tx: kaspa.Transaction, valid: boolean) => {
  expect(validate(tx.serializeToSafeJSON()).valid).toBe(valid);
};

async function newContract(expiryMs: bigint) {
  const [buyer, seller, wallet] = [kaspa.Keypair.random(), kaspa.Keypair.random(), kaspa.Keypair.random()];
  const { secret, secretHash } = createSecret();
  const xOnly = (pair: kaspa.Keypair) => kaspa.XOnlyPublicKey.fromAddress(pair.toAddress('simnet')).toString();
  const terms: HtlcTerms = { secretHash, recipientPubKey: xOnly(seller), refundPubKey: xOnly(buyer), expiryMs };
  const redeemScript = buildRedeemScript(terms);
  const utxo: ChainUtxo = await net.fund(redeemScript, AMOUNT);
  const destination = wallet.toAddress('simnet').toString();
  const spend = (path: SpendPath, feeSompi?: bigint) => {
    const privateKey = (path.kind === 'redeem' ? seller : buyer).privateKey;
    const request = { network: 'simnet', redeemScript, utxo, destination, privateKey, path } as const;
    return buildSignedSpend({ ...request, feeSompi: feeSompi ?? minimumFee(request) * 2n });
  };
  return {
    terms: { ...terms, expiryMs: expiryMs.toString() },
    redeemScript,
    utxo,
    destination,
    redeem: (feeSompi?: bigint) => spend({ kind: 'redeem', secret }, feeSompi),
    redeemWith: (other: string) => spend({ kind: 'redeem', secret: other }),
    refund: () => spend({ kind: 'refund', expiryMs }),
    sellerKey: seller.privateKey,
  };
}

/** Submits a transaction the way the app does: restored from its stored text. */
async function submit(tx: kaspa.Transaction): Promise<'ACCEPTED' | ReturnType<typeof classifyNodeError>> {
  const transaction = kaspa.Transaction.deserializeFromSafeJSON(tx.serializeToSafeJSON());
  try {
    const { transactionId } = await net.rpc.submitTransaction({ transaction, allowOrphan: false });
    expect(transactionId).toBe(tx.id);
    return 'ACCEPTED';
  } catch (error) {
    const kind = classifyNodeError(error);
    if (kind === 'UNKNOWN') throw error;
    return kind;
  }
}

const received = async (address: string) => (await getUtxos(net.rpc, address)).map((utxo) => utxo.amount);
const inOneDay = () => BigInt(Date.now() + DAY);
const soon = async () => (await net.pastMedianTime()) + 1_000n;

describe('contract on the private network (section 14)', () => {
  it('redeems with the correct secret', async () => {
    const contract = await newContract(inOneDay());
    const tx = contract.redeem();
    expectEngine(tx, true);
    expect(await submit(tx)).toBe('ACCEPTED');
    await net.mine(5);
    expect(await received(contract.destination)).toEqual([tx.outputs[0].value]);
  });

  it('rejects a wrong secret', async () => {
    const contract = await newContract(inOneDay());
    const tx = contract.redeemWith('43'.repeat(32));
    expectEngine(tx, false);
    expect(await submit(tx)).toBe('SCRIPT_FAILED');
  });

  it('refuses a refund before expiry and accepts it afterwards', async () => {
    const contract = await newContract(inOneDay());
    const tx = contract.refund();
    expectEngine(tx, true); // the engine alone cannot decide this
    expect(await submit(tx)).toBe('NOT_FINALIZED');

    const expiring = await newContract(await soon());
    await net.mineUntilAfter(BigInt(expiring.terms.expiryMs));
    expect(await submit(expiring.refund())).toBe('ACCEPTED');
    await net.mine(5);
    expect(await received(expiring.destination)).toHaveLength(1);
  });

  it('redeems after expiry while the contract is unspent', async () => {
    const contract = await newContract(await soon());
    await net.mineUntilAfter(BigInt(contract.terms.expiryMs));
    expect(await submit(contract.redeem())).toBe('ACCEPTED');
  });

  it('rejects a fee of 50,000 sompi and accepts the estimated one', async () => {
    const contract = await newContract(inOneDay());
    expect(await submit(contract.redeem(50_000n))).toBe('FEE_TOO_LOW');
    const { estimate } = await net.rpc.getFeeEstimate();
    const request = { ...contract, network: 'simnet', privateKey: contract.sellerKey } as const;
    expect(await submit(contract.redeem(estimateRedeemFee(request, estimate.priorityBucket.feerate)))).toBe('ACCEPTED');
  });

  it('recognises a transaction that was already submitted or accepted', async () => {
    const tx = (await newContract(inOneDay())).redeem();
    expect(await submit(tx)).toBe('ACCEPTED');
    expect(await submit(tx)).toBe('ALREADY_IN_MEMPOOL');
    await net.mine(5);
    // Depending on how long ago it was accepted, the node may only know that the UTXO is gone.
    expect(['ALREADY_ACCEPTED', 'UTXO_UNKNOWN']).toContain(await submit(tx));
  });

  it('reports a competing spend as a conflict', async () => {
    const contract = await newContract(await soon());
    await net.mineUntilAfter(BigInt(contract.terms.expiryMs));
    expect(await submit(contract.refund())).toBe('ACCEPTED');
    expect(await submit(contract.redeem())).toBe('CONFLICT');
  });
});

describe('states from a real chain (section 7)', () => {
  it('follows a redeem for both users', async () => {
    const { terms, utxo, destination, redeem } = await newContract(inOneDay());
    const common = { network: 'simnet', terms, agreedAmountSompi: AMOUNT.toString(), lastCheck: null } as const;
    let buyer = buyRecord({ ...common, state: 'AWAITING_FUNDS', contractUtxo: null, destination: null });
    let seller = sellRecord({ ...common, state: 'IMPORTED', contractUtxo: toStoredUtxo(utxo), destination });
    const check = async () => {
      const [a, b] = [updateBuy(buyer, await readChainView(net.rpc, buyer)), updateSell(seller, await readChainView(net.rpc, seller), true)];
      [buyer, seller] = [a.record, b.record];
      return [buyer.state, a.notice, seller.state, b.notice];
    };
    expect(await check()).toEqual(['AWAITING_FUNDS', 'CONFIRMING', 'IMPORTED', 'CONFIRMING']);
    await net.mine(100);
    expect(await check()).toEqual(['FUNDED', null, 'IMPORTED', 'CONFIRMING']);
    expect(buyer.contractUtxo).toEqual(toStoredUtxo(utxo));

    const tx = redeem();
    seller = { ...seller, state: 'REDEEM_SUBMITTED', submittedTxId: tx.id };
    expect(await submit(tx)).toBe('ACCEPTED');
    expect(await check()).toEqual(['FUNDED', null, 'REDEEM_SUBMITTED', null]); // in the mempool
    await net.mine(5);
    expect(await check()).toEqual(['REDEEMED', null, 'REDEEM_SUBMITTED', 'CONFIRMING']);
    await net.mine(100);
    expect(await check()).toEqual(['REDEEMED', null, 'REDEEMED', null]);
  });

  it('follows a refund for both users', async () => {
    const { terms, utxo, destination, refund } = await newContract(await soon());
    const common = { network: 'simnet', terms, contractUtxo: toStoredUtxo(utxo), destination } as const;
    let buyer = buyRecord({ ...common, state: 'FUNDED' });
    const seller = sellRecord({ ...common, state: 'IMPORTED' });
    const check = async () => {
      const result = updateBuy(buyer, await readChainView(net.rpc, buyer));
      buyer = result.record;
      return [buyer.state, result.notice];
    };
    await net.mineUntilAfter(BigInt(terms.expiryMs));
    expect(await check()).toEqual(['REFUND_AVAILABLE', null]);
    const tx = refund();
    buyer = { ...buyer, state: 'REFUND_SUBMITTED', submittedTxId: tx.id };
    expect(await submit(tx)).toBe('ACCEPTED');
    expect(await check()).toEqual(['REFUND_SUBMITTED', null]);
    await net.mine(105);
    expect(await check()).toEqual(['REFUNDED', null]);
    expect(updateSell(seller, await readChainView(net.rpc, seller), false).record.state).toBe('LOST');
  });
});
