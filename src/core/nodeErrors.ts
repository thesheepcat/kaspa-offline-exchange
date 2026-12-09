export type NodeErrorKind =
  | 'ALREADY_IN_MEMPOOL'
  | 'ALREADY_ACCEPTED'
  | 'CONFLICT'
  | 'UTXO_UNKNOWN'
  | 'NOT_FINALIZED'
  | 'FEE_TOO_LOW'
  | 'SCRIPT_FAILED'
  | 'UNKNOWN';

// Section 8.8, observed with kaspad v2.1.0.
const PATTERNS: readonly (readonly [string, NodeErrorKind])[] = [
  ['is already in the mempool', 'ALREADY_IN_MEMPOOL'],
  ['was already accepted by the consensus', 'ALREADY_ACCEPTED'],
  ['already spent by transaction', 'CONFLICT'],
  ['is an orphan where orphan is disallowed', 'UTXO_UNKNOWN'],
  ['is not finalized', 'NOT_FINALIZED'],
  ['which is under the required amount of', 'FEE_TOO_LOW'],
  ['failed to verify the signature script', 'SCRIPT_FAILED'],
];

/** `UNKNOWN` includes timeouts. It does not mean that the transaction failed: check the chain before a retry. */
export function classifyNodeError(error: unknown): NodeErrorKind {
  const text = error instanceof Error ? error.message : String(error);
  return PATTERNS.find(([part]) => text.includes(part))?.[1] ?? 'UNKNOWN';
}

export const countsAsSubmitted = (kind: NodeErrorKind): boolean => kind === 'ALREADY_IN_MEMPOOL' || kind === 'ALREADY_ACCEPTED';
