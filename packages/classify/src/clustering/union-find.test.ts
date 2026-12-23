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

  it('avoids clustering homonymous accounts when at least one has 0 spend', () => {
    // Both have 0 spend and identical page name
    const res1 = buildHardClusters([
      {
        advertiserId: 'meta:101',
        name: 'Pulso Federal',
        spendArs: 0,
        spendUsd: 0,
        bylineNormalized: 'PULSO FEDERAL',
      },
      {
        advertiserId: 'meta:102',
        name: 'pulso federal',
        spendArs: 0,
        spendUsd: 0,
        bylineNormalized: 'PULSO FEDERAL',
      },
    ]);
    expect(res1.clusters.length).toBe(0);

    // One has positive spend, one has 0 spend
    const res2 = buildHardClusters([
      {
        advertiserId: 'meta:201',
        name: 'El Impacto',
        spendArs: 50000,
        spendUsd: 50,
        bylineNormalized: 'EL IMPACTO',
      },
      {
        advertiserId: 'meta:202',
        name: 'El Impacto',
        spendArs: 0,
        spendUsd: 0,
        bylineNormalized: 'EL IMPACTO',
      },
    ]);
    expect(res2.clusters.length).toBe(0);
  });

  it('groups homonymous accounts when both have positive spend and tags them explicitly', () => {
    const res = buildHardClusters([
      {
        advertiserId: 'meta:301',
        name: 'Página Política',
        spendArs: 100000,
        spendUsd: 100,
        bylineNormalized: 'RESPONSABLE LEGAL',
      },
      {
        advertiserId: 'meta:302',
        name: 'Página Política',
        spendArs: 200000,
        spendUsd: 200,
        bylineNormalized: 'RESPONSABLE LEGAL',
      },
    ]);

    expect(res.clusters.length).toBe(1);
    expect(res.clusters[0]?.members.sort()).toEqual(['meta:301', 'meta:302']);
    expect(res.clusters[0]?.reasons).toContain('Cuentas homónimas de la misma página');
  });

  it('links accounts with different names even if one has 0 spend', () => {
    const res = buildHardClusters([
      {
        advertiserId: 'meta:401',
        name: 'Ariel Sujarchuk',
        spendArs: 0,
        spendUsd: 0,
        bylineNormalized: 'AGENCIA DIGITAL',
      },
      {
        advertiserId: 'meta:402',
        name: 'Carlos Beto Ramil',
        spendArs: 15000,
        spendUsd: 15,
        bylineNormalized: 'AGENCIA DIGITAL',
      },
    ]);

    expect(res.clusters.length).toBe(1);
    expect(res.clusters[0]?.members.sort()).toEqual(['meta:401', 'meta:402']);
  });
});
