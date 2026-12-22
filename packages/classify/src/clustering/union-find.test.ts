import { describe, it, expect } from 'vitest';
import { UnionFind, buildHardClusters } from './union-find.js';

describe('UnionFind', () => {
  it('adds elements as disjoint sets', () => {
    const uf = new UnionFind();
    uf.add('A');
    uf.add('B');

    expect(uf.find('A')).toBe('A');
    expect(uf.find('B')).toBe('B');
  });

  it('merges sets and performs path compression', () => {
    const uf = new UnionFind();
    uf.union('A', 'B');
    uf.union('B', 'C');

    expect(uf.find('A')).toBe(uf.find('C'));
    expect(uf.find('B')).toBe(uf.find('C'));

    const clusters = uf.getClusters();
    const cluster = clusters.get(uf.find('A'));
    expect(cluster).toBeDefined();
    expect(cluster?.sort()).toEqual(['A', 'B', 'C']);
  });

  it('buildHardClusters links accounts by shared normalized byline', () => {
    const { clusters } = buildHardClusters([
      { advertiserId: 'meta:1', bylineNormalized: 'TALAR PRODUCCIONES S.A.' },
      { advertiserId: 'meta:2', bylineNormalized: 'TALAR PRODUCCIONES S.A.' },
      { advertiserId: 'meta:3', bylineNormalized: 'OTRA EMPRESA S.A.' },
    ]);

    expect(clusters.length).toBe(1);
    expect(clusters[0]?.members.sort()).toEqual(['meta:1', 'meta:2']);
  });

  it('buildHardClusters links accounts sharing creatives in a 14-day window', () => {
    const { clusters } = buildHardClusters([
      {
        advertiserId: 'adv:A',
        creatives: [{ creativeHash: 'hash-xyz', publishedDate: '2023-10-01' }],
      },
      {
        advertiserId: 'adv:B',
        creatives: [{ creativeHash: 'hash-xyz', publishedDate: '2023-10-05' }],
      },
      {
        advertiserId: 'adv:C',
        creatives: [{ creativeHash: 'hash-xyz', publishedDate: '2023-11-20' }], // outside 14 days
      },
    ]);

    expect(clusters.length).toBe(1);
    expect(clusters[0]?.members.sort()).toEqual(['adv:A', 'adv:B']);
  });
});
