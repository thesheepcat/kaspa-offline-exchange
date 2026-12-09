import { describe, expect, it } from 'vitest';
import { normalizeNodeUrl } from '@/core/nodeUrl';

describe('normalizeNodeUrl on Testnet 10 (section 10.1)', () => {
  it.each([
    ['192.168.1.250', 'ws://192.168.1.250:17210'],
    ['my-node.com', 'wss://my-node.com'],
    ['my-node.com:17210', 'ws://my-node.com:17210'],
    ['ws://my-node.com', 'ws://my-node.com:17210'],
    ['wss://my-node.com:443/kaspa', 'wss://my-node.com:443/kaspa'],
    ['http://x.com', null],
    ['', null],
    ['  192.168.1.250  ', 'ws://192.168.1.250:17210'],
    ['ws://user:pass@my-node.com', null],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeNodeUrl(input, 'testnet-10')).toBe(expected);
  });

  it('uses the mainnet port on mainnet', () => {
    expect(normalizeNodeUrl('192.168.1.250', 'mainnet')).toBe('ws://192.168.1.250:17110');
  });
});
