import * as kaspa from '@/wasm/kaspa/kaspa.js';

export type NetworkId = 'mainnet' | 'testnet-10' | 'simnet'; // simnet: automated tests only

const ADDRESS_PREFIX: Record<NetworkId, string> = { mainnet: 'kaspa', 'testnet-10': 'kaspatest', simnet: 'kaspasim' };

export interface HtlcTerms {
  secretHash: string; // 64 hex: SHA-256 of the 32-byte secret
  recipientPubKey: string; // 64 hex, x-only: User B's temporary key
  refundPubKey: string; // 64 hex, x-only: User A's temporary key
  expiryMs: bigint; // Unix time in milliseconds
}

export interface ContractUtxo {
  transactionId: string;
  index: number;
  amount: bigint;
  blockDaaScore: bigint;
}

const HEX32 = /^[0-9a-f]{64}$/;
const LOCK_TIME_THRESHOLD = 500_000_000_000n; // below this, consensus reads a lock time as a DAA score

export function buildRedeemScript(t: HtlcTerms): string {
  for (const v of [t.secretHash, t.recipientPubKey, t.refundPubKey]) {
    if (!HEX32.test(v)) throw new Error('Expected 32 bytes of lowercase hex');
  }
  if (t.expiryMs < LOCK_TIME_THRESHOLD) throw new Error('Expiry must be a millisecond timestamp');
  const O = kaspa.Opcodes;
  return new kaspa.ScriptBuilder()
    .addOp(O.OpIf)
    .addOp(O.OpSize).addI64(32n).addOp(O.OpEqualVerify)
    .addOp(O.OpSHA256).addData(t.secretHash).addOp(O.OpEqualVerify)
    .addData(t.recipientPubKey).addOp(O.OpCheckSig)
    .addOp(O.OpElse)
    .addLockTime(t.expiryMs).addOp(O.OpCheckLockTimeVerify) // Kaspa's CLTV pops its operand: no OpDrop
    .addData(t.refundPubKey).addOp(O.OpCheckSig)
    .addOp(O.OpEndIf)
    .toString();
}

export function contractAddress(redeemScript: string, network: NetworkId): string {
  const address = kaspa.addressFromScriptPublicKey(kaspa.payToScriptHashScript(redeemScript), network);
  if (!address) throw new Error('Cannot derive the contract address');
  return address.toString();
}

export type SpendPath =
  | { kind: 'redeem'; secret: string } // 64 hex
  | { kind: 'refund'; expiryMs: bigint };

export interface SpendRequest {
  network: NetworkId;
  redeemScript: string;
  utxo: ContractUtxo;
  destination: string; // already validated with parseAddress()
  privateKey: string; // 64 hex
  path: SpendPath;
  feeSompi: bigint;
}

export function buildSignedSpend(r: SpendRequest): kaspa.Transaction {
  if (r.feeSompi <= 0n || r.feeSompi >= r.utxo.amount) throw new Error('Invalid fee');
  if (r.path.kind === 'redeem' && !HEX32.test(r.path.secret)) throw new Error('Invalid secret');
  const scriptPublicKey = kaspa.payToScriptHashScript(r.redeemScript);
  const entry: kaspa.IUtxoEntry = {
    address: new kaspa.Address(contractAddress(r.redeemScript, r.network)),
    outpoint: { transactionId: r.utxo.transactionId, index: r.utxo.index },
    amount: r.utxo.amount,
    scriptPublicKey,
    blockDaaScore: r.utxo.blockDaaScore,
    isCoinbase: false,
  };
  const value = r.utxo.amount - r.feeSompi;
  // Creates a version 0 transaction with sequence 0 on its only input.
  const tx = kaspa.createTransaction([entry], [{ address: r.destination, amount: value }], 0n, '', 1);
  tx.lockTime = r.path.kind === 'refund' ? r.path.expiryMs : 0n;
  const storageMass = kaspa.calculateStorageMass(r.network, [Number(r.utxo.amount)], [Number(value)]);
  if (storageMass === undefined) throw new Error('Cannot compute the storage mass');
  tx.storageMass = storageMass; // not updateTransactionMass(): it stores the overall mass here

  // The returned signature already includes its push opcode (0x41) and sighash byte.
  const signature = kaspa.createInputSignature(tx, 0, new kaspa.PrivateKey(r.privateKey), kaspa.SighashType.All);
  const branch = r.path.kind === 'redeem' ? `20${r.path.secret}51` : '00'; // <secret> OP_TRUE | OP_FALSE
  const inputs = tx.inputs;
  inputs[0].signatureScript = kaspa.payToScriptHashSignatureScript(r.redeemScript, signature + branch);
  tx.inputs = inputs; // the getter returns copies: assign them back
  tx.finalize();
  return tx;
}

/** Minimum fee for this spend. Must be measured on a signed draft: an unsigned one is underestimated. */
export function minimumFee(r: Omit<SpendRequest, 'feeSompi'>): bigint {
  const draft = buildSignedSpend({ ...r, feeSompi: 200_000n });
  const fee = kaspa.calculateTransactionFee(r.network, draft, 1);
  if (fee === undefined) throw new Error('The transaction exceeds the standard mass limit');
  return fee;
}

/** Never call `new Address()` on unchecked text: on malformed input the SDK aborts the WASM instance. */
export function parseAddress(text: string, network: NetworkId): kaspa.Address | null {
  const value = text.trim();
  if (!kaspa.Address.validate(value)) return null;
  const address = new kaspa.Address(value);
  return address.prefix === ADDRESS_PREFIX[network] ? address : null;
}
