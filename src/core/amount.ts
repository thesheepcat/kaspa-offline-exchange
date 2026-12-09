import { MAX_AMOUNT_SOMPI, MIN_AMOUNT_SOMPI, SOMPI_PER_KAS } from './constants';

/** Parses a decimal KAS amount such as `12.5`, or returns null. Never goes through floating point. */
export function parseKas(text: string): bigint | null {
  const match = /^(\d{1,12})(?:\.(\d{1,8}))?$/.exec(text.trim());
  if (!match) return null;
  return BigInt(match[1]) * SOMPI_PER_KAS + BigInt((match[2] ?? '').padEnd(8, '0'));
}

/** The exact amount without trailing zeros or grouping, so that it can be copied into a wallet. */
export function formatKas(sompi: bigint): string {
  if (sompi < 0n) return `-${formatKas(-sompi)}`;
  const fraction = (sompi % SOMPI_PER_KAS).toString().padStart(8, '0').replace(/0+$/, '');
  return `${sompi / SOMPI_PER_KAS}${fraction && `.${fraction}`}`;
}

export function isAmountAllowed(sompi: bigint): boolean {
  return sompi >= MIN_AMOUNT_SOMPI && sompi <= MAX_AMOUNT_SOMPI;
}
