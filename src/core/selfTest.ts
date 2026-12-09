import { buildRedeemScript, buildSignedSpend, contractAddress, minimumFee } from './htlc';
import { buildValidatedSpend } from './meeting';
import * as vector from './testVector';
import type { ValidateTransaction } from './types';

/**
 * Runs the specification's test vector in the running build and throws on any difference.
 * Unit tests cannot replace it: a minified bundle or another WebView can behave differently.
 */
export function sdkSelfTest(): void {
  const same = (name: string, actual: unknown, expected: unknown) => {
    if (actual !== expected) throw new Error(`Self-test failed: ${name}`);
  };
  const script = buildRedeemScript(vector.terms);
  same('redeem script', script, vector.REDEEM_SCRIPT);
  same('contract address', contractAddress(script, vector.NETWORK), vector.CONTRACT_ADDRESS);
  same('redeem fee', minimumFee(vector.redeem), 184_400n);
  same('refund fee', minimumFee(vector.refund), 181_100n);
  same('redeem transaction', buildSignedSpend({ ...vector.redeem, feeSompi: 368_800n }).id, vector.REDEEM_TX_ID);
  same('refund transaction', buildSignedSpend({ ...vector.refund, feeSompi: 362_200n }).id, vector.REFUND_TX_ID);
}

/**
 * Runs the same vector through the engine, and throws unless it accepts the correct spends and rejects a wrong secret.
 * The rejection matters as much: an engine that accepts everything must never lead to a green result.
 */
export function engineSelfTest(validate: ValidateTransaction): void {
  const redeem = buildValidatedSpend({ ...vector.redeem, feeSompi: 368_800n }, validate);
  const refund = buildValidatedSpend({ ...vector.refund, feeSompi: 362_200n }, validate);
  if (redeem.transactionId !== vector.REDEEM_TX_ID || refund.transactionId !== vector.REFUND_TX_ID) throw new Error('Self-test failed: engine');
  const wrong = buildSignedSpend({ ...vector.redeem, path: { kind: 'redeem', secret: '43'.repeat(32) }, feeSompi: 368_800n });
  if (validate(wrong.serializeToSafeJSON()).valid !== false) throw new Error('Self-test failed: the engine accepts a wrong secret');
}
