import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { parseAddress, type NetworkId } from './htlc';

/** B's temporary address, as entered by A. Returns its x-only public key, or null if it cannot be used. */
export function recipientKeyFromAddress(text: string, network: NetworkId): string | null {
  const address = parseAddress(text, network);
  if (!address || address.version !== 'PubKey') return null;
  try {
    return kaspa.XOnlyPublicKey.fromAddress(address).toString();
  } catch {
    return null; // a valid checksum around bytes that are not a public key
  }
}

/**
 * A payout or refund address from a wallet. Keeps only the address of a QR code such as `kaspa:…?amount=1`.
 * `forbidden` holds the contract address and the temporary address: coins sent there would be hard to recover.
 */
export function parseDestination(text: string, network: NetworkId, forbidden: readonly string[]): string | null {
  const address = parseAddress(text.trim().split('?')[0], network)?.toString();
  return address && !forbidden.includes(address) ? address : null;
}
