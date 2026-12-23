import { describe, it, expect } from 'vitest';
import {
  getCanonicalClusterKey,
  deduplicateClustersByMembers,
  sortHardClustersBySpend,
} from './cluster.js';

describe('Cluster Script Utilities', () => {
  it('generates a canonical key by sorting advertiser IDs consistently', () => {
    const key1 = getCanonicalClusterKey(['meta:302', 'meta:101', 'google:205']);
    const key2 = getCanonicalClusterKey(['google:205', 'meta:302', 'meta:101']);
    const key3 = getCanonicalClusterKey(['meta:101', 'google:205', 'meta:302']);

    expect(key1).toBe('google:205,meta:101,meta:302');
    expect(key1).toBe(key2);
    expect(key2).toBe(key3);
  });

  it('deduplicates clusters with identical member sets regardless of input order', () => {
    const rawClusters = [
      { id: 'c1', members: ['adv:A', 'adv:B', 'adv:C'] },
      { id: 'c2', members: ['adv:C', 'adv:A', 'adv:B'] }, // Duplicado
      { id: 'c3', members: ['adv:A', 'adv:B'] },          // Distinto
      { id: 'c4', members: ['adv:B', 'adv:A'] },          // Duplicado de c3
      { id: 'c5', members: ['adv:D', 'adv:E'] },          // Distinto
    ];

    const deduplicated = deduplicateClustersByMembers(rawClusters);

    expect(deduplicated.map((c) => c.id)).toEqual(['c1', 'c3', 'c5']);
  });

  it('preserves clusters when all member sets are unique', () => {
    const uniqueClusters = [
      { id: 'c1', members: ['adv:1', 'adv:2'] },
      { id: 'c2', members: ['adv:3', 'adv:4'] },
      { id: 'c3', members: ['adv:5', 'adv:6'] },
    ];

    const deduplicated = deduplicateClustersByMembers(uniqueClusters);
    expect(deduplicated).toHaveLength(3);
  });

  it('orders Layer A clusters by total spend USD descending', () => {
    const spendMap = new Map<string, number>([
      ['adv:1', 100],
      ['adv:2', 200], // c1 sum: 300
      ['adv:3', 500],
      ['adv:4', 700], // c2 sum: 1200
      ['adv:5', 50],
      ['adv:6', 50],  // c3 sum: 100
    ]);

    const rawClusters = [
      { id: 'c1', members: ['adv:1', 'adv:2'] },
      { id: 'c2', members: ['adv:3', 'adv:4'] },
      { id: 'c3', members: ['adv:5', 'adv:6'] },
    ];

    const sorted = sortHardClustersBySpend(rawClusters, spendMap);

    expect(sorted.map((c) => c.id)).toEqual(['c2', 'c1', 'c3']);
    expect(sorted[0]?.totalSpendUsd).toBe(1200);
    expect(sorted[1]?.totalSpendUsd).toBe(300);
    expect(sorted[2]?.totalSpendUsd).toBe(100);
  });
});
