import type { HtlcTerms, SpendRequest } from './htlc';

// Public test vector from section 4.4 of the specification. These keys are not secret.
export const NETWORK = 'testnet-10';
export const key = (n: number) => n.toString(16).padStart(64, '0');
export const DESTINATION = 'kaspatest:qrunpzspjfvvxyzfx38ct7ya2g5m2vwggkpklxdsscqlzyauuqm0jaux3xvse';
export const CONTRACT_ADDRESS = 'kaspatest:pzrdkz0lrxe70yqmeh6mrqpec86tk7q0t6ccy7pld589p2h5hqu4u4q6xzn79';
export const REDEEM_TX_ID = '3f8658d90efc5dc426ad0c09e847926da9a292face0ff6d881eaeb51d8713a47'; // fee 368,800
export const REFUND_TX_ID = 'a318e56daabd1a4b275c6332739a59ecf3b5426cd6525f1585362256ffb973cb'; // fee 362,200
export const REDEEM_SCRIPT =
  '6382012088a820425ed4e4a36b30ea21b90e21c712c649e8214c29b7eaf68089d1039c6e55384c8820c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5ac670600505c18a301b02079be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798ac68';

export const terms: HtlcTerms = {
  secretHash: '425ed4e4a36b30ea21b90e21c712c649e8214c29b7eaf68089d1039c6e55384c',
  refundPubKey: '79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798',
  recipientPubKey: 'c6047f9441ed7d6d3045406e95c07cd85c778e4b8cef3ca7abac09b95c709ee5',
  expiryMs: 1_800_000_000_000n,
};

type Draft = Omit<SpendRequest, 'feeSompi'>;
const base = {
  network: NETWORK,
  redeemScript: REDEEM_SCRIPT,
  utxo: { transactionId: '11'.repeat(32), index: 0, amount: 10_000_000_000n, blockDaaScore: 1000n },
  destination: DESTINATION,
} as const;
export const redeem: Draft = { ...base, privateKey: key(2), path: { kind: 'redeem', secret: '42'.repeat(32) } };
export const refund: Draft = { ...base, privateKey: key(1), path: { kind: 'refund', expiryMs: terms.expiryMs } };
