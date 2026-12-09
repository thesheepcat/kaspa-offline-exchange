export const SOMPI_PER_KAS = 100_000_000n;

const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

// Section 4.6
export const MIN_AMOUNT_SOMPI = 1n * SOMPI_PER_KAS;
export const MAX_AMOUNT_SOMPI = 10_000_000n * SOMPI_PER_KAS;
export const DEFAULT_EXPIRY_DAYS = 5;
export const MIN_EXPIRY_DAYS = 1;
export const MAX_EXPIRY_DAYS = 30;
/** DAA score. Before A can share the contract, and before a submitted spend counts as final. */
export const CONFIRMATIONS = 100n;
/** DAA score, before B is ready to meet. */
export const READY_CONFIRMATIONS = 6_000n;

// Section 4.5
export const MAX_FEE_WITHOUT_CONFIRMATION = SOMPI_PER_KAS / 10n;
/** Sompi per gram. `minimumFee()` is based on it. */
export const MINIMUM_FEE_RATE = 100;

// Sections 5 and 8.2
export const MAX_IMPORT_LENGTH = 10 * 1024;
export const MAX_DESCRIPTION_LENGTH = 80;
export const MAX_IMPORT_EXPIRY_MS = 31 * DAY_MS;

// Section 8.4
export const GREEN_MIN_TIME_LEFT_MS = 24 * HOUR_MS;
export const AMBER_MIN_TIME_LEFT_MS = 6 * HOUR_MS;
export const PAST_MEDIAN_TIME_LAG_MS = 135_000;
export const MAX_CLOCK_DIFFERENCE_MS = 10 * MINUTE_MS;

// Section 6.1
export const MIN_PASSWORD_LENGTH = 10;
export const PBKDF2_ITERATIONS = 600_000;
/** A higher value in a foreign file would only freeze the app. */
export const MAX_PBKDF2_ITERATIONS = 10_000_000;
export const LOCK_AFTER_MS = 15 * MINUTE_MS;
/** Sections 8.5 and 6.2: how long a revealed secret or key stays on screen. */
export const HIDE_AFTER_MS = 2 * MINUTE_MS;
