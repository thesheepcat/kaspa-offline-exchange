import * as kaspa from '@/wasm/kaspa/kaspa.js';
import { MAX_IMPORT_LENGTH } from './constants';

export const HEX32 = /^[0-9a-f]{64}$/;

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** Returns null unless the text is the one canonical, unpadded encoding of its bytes. */
export function base64UrlDecode(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return base64UrlEncode(bytes) === text ? bytes : null;
}

const checksum = (body: string) => kaspa.sha256FromText(body).slice(0, 8);

/** `<tag>.<base64url JSON>.<checksum>`, the envelope of contract texts and backups. */
export function encodeEnvelope(tag: string, value: unknown): string {
  const body = base64UrlEncode(new TextEncoder().encode(JSON.stringify(value)));
  return `${tag}.${body}.${checksum(body)}`;
}

export type FormatError = 'TOO_LARGE' | 'WRONG_TYPE' | 'UNKNOWN_VERSION' | 'DAMAGED' | 'INVALID';
export type Parsed<T> = { ok: true; value: T } | { ok: false; error: FormatError };
export const failed = (error: FormatError) => ({ ok: false, error }) as const;

export function decodeEnvelope(tag: string, input: string): Parsed<Record<string, unknown>> {
  if (input.length > MAX_IMPORT_LENGTH) return failed('TOO_LARGE');
  const parts = input.trim().split('.');
  if (parts[0] !== tag) {
    const family = tag.replace(/\d+$/, '');
    return failed(new RegExp(`^${family}\\d+$`).test(parts[0]) ? 'UNKNOWN_VERSION' : 'WRONG_TYPE');
  }
  if (parts.length !== 3 || checksum(parts[1]) !== parts[2]) return failed('DAMAGED');
  const bytes = base64UrlDecode(parts[1]);
  if (!bytes) return failed('INVALID');
  try {
    const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return failed('INVALID');
    return { ok: true, value: value as Record<string, unknown> };
  } catch {
    return failed('INVALID');
  }
}

export function hasExactKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const actual = Object.keys(value);
  return actual.length === keys.length && keys.every((key) => Object.hasOwn(value, key));
}

/** Parses a canonical, non-negative decimal string of up to 20 digits, or returns null. */
export function parseDecimal(value: unknown): bigint | null {
  return typeof value === 'string' && /^(0|[1-9]\d{0,19})$/.test(value) ? BigInt(value) : null;
}
