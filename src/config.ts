import type { NetworkId } from '@/core/htlc';

/** A build for automated tests, made only by `npm run test:e2e`. It shows a banner and adds the private test network. */
export const IS_TEST_BUILD = import.meta.env.MODE === 'test-build';

/** Testnet 10 is the default for new exchanges. The user chooses Mainnet in the settings. */
export const ENABLED_NETWORKS: readonly NetworkId[] = ['testnet-10', 'mainnet', ...(IS_TEST_BUILD ? (['simnet'] as const) : [])];
