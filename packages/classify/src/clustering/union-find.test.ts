import { describe, it, expect } from 'vitest';
import { UnionFind, buildHardClusters,
  describeHardClusterEvidence,
  formatHardClusterEvidence,
} from './union-find.js';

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

  it('avoids clustering when the complete group has the exact same normalized name', () => {
    // Dos cuentas homónimas de la misma página no deben formar un clúster
    const resHomonymsOnly = buildHardClusters([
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

    expect(resHomonymsOnly.clusters.length).toBe(0);

    // Pero si el grupo incluye cuentas con nombres distintos, sí forma un clúster y etiqueta homónimos
    const resMixed = buildHardClusters([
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
      {
        advertiserId: 'meta:303',
        name: 'Página Económica',
        spendArs: 150000,
        spendUsd: 150,
        bylineNormalized: 'RESPONSABLE LEGAL',
      },
    ]);

    expect(resMixed.clusters.length).toBe(1);
    expect(resMixed.clusters[0]?.members.sort()).toEqual(['meta:301', 'meta:302', 'meta:303']);
    expect(resMixed.clusters[0]?.reasons).toContain('Cuentas homónimas de la misma página');
  });

  it('excludes empty, short (<4 chars), or generic placeholder bylines', () => {
    const genericBylines = [
      '',
      '   ',
      'abc',
      'sin descargo',
      'Sin Descargo',
      'SIN DESCARGO',
      'null',
      'NULL',
      'undefined',
      'unknown',
      'facebook',
      'instagram',
      'meta',
    ];

    for (const byline of genericBylines) {
      const res = buildHardClusters([
        { advertiserId: 'adv:1', name: 'Cuenta 1', bylineNormalized: byline },
        { advertiserId: 'adv:2', name: 'Cuenta 2', bylineNormalized: byline },
      ]);
      expect(res.clusters.length, `Expected byline "${byline}" to be ignored`).toBe(0);
    }

    // Un byline legítimo de >= 4 caracteres sí agrupa
    const resValid = buildHardClusters([
      { advertiserId: 'adv:1', name: 'Cuenta 1', bylineNormalized: 'AGENCIA DE MEDIOS S.A.' },
      { advertiserId: 'adv:2', name: 'Cuenta 2', bylineNormalized: 'AGENCIA DE MEDIOS S.A.' },
    ]);
    expect(resValid.clusters.length).toBe(1);
    expect(resValid.clusters[0]?.members.sort()).toEqual(['adv:1', 'adv:2']);
  });

  it('excludes generic platform domains (facebook.com, wa.me, etc.) but groups legitimate domains', () => {
    const genericDomains = [
      'facebook.com',
      'https://facebook.com/pagina',
      'fb.com',
      'https://fb.me/campana',
      'instagram.com',
      'wa.me',
      'https://wa.me/5491112345678',
      'whatsapp.com',
      'api.whatsapp.com',
      'https://api.whatsapp.com/send?phone=123',
      'linktr.ee',
      'https://linktr.ee/candidato',
      'bit.ly',
      'https://bit.ly/3xyz',
      'youtube.com',
      'youtu.be',
      't.me',
      'x.com',
      'twitter.com',
      'google.com',
    ];

    for (const domain of genericDomains) {
      const res = buildHardClusters([
        { advertiserId: 'adv:1', name: 'Página Alpha', linkDomains: [domain] },
        { advertiserId: 'adv:2', name: 'Página Beta', linkDomains: [domain] },
      ]);
      expect(res.clusters.length, `Expected generic domain "${domain}" to be ignored`).toBe(0);
    }

    // Dominio legítimo sí agrupa cuentas con nombres distintos
    const resLegit = buildHardClusters([
      { advertiserId: 'adv:1', name: 'Página Alpha', linkDomains: ['https://campana-oficial.com.ar/noticia'] },
      { advertiserId: 'adv:2', name: 'Página Beta', linkDomains: ['campana-oficial.com.ar'] },
    ]);
    expect(resLegit.clusters.length).toBe(1);
    expect(resLegit.clusters[0]?.members.sort()).toEqual(['adv:1', 'adv:2']);
  });

  it('discards clusters with > 35 accounts as sanity guard against metadata collisions', () => {
    // 36 cuentas que comparten el mismo byline
    const largeGroup = Array.from({ length: 36 }, (_, i) => ({
      advertiserId: `adv:${i + 1}`,
      name: `Campaña Distrito #${i + 1}`,
      bylineNormalized: 'MINISTERIO DE COORDINACION PROVINCIAL',
    }));

    const resLarge = buildHardClusters(largeGroup);
    expect(resLarge.clusters.length).toBe(0);

    // 35 cuentas sí son aceptadas
    const maxAllowedGroup = Array.from({ length: 35 }, (_, i) => ({
      advertiserId: `adv:${i + 1}`,
      name: `Campaña Distrito #${i + 1}`,
      bylineNormalized: 'MINISTERIO DE COORDINACION PROVINCIAL',
    }));

    const resAllowed = buildHardClusters(maxAllowedGroup);
    expect(resAllowed.clusters.length).toBe(1);
    expect(resAllowed.clusters[0]?.members.length).toBe(35);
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

describe('describeHardClusterEvidence', () => {
  const ad = (hash: string, date: string) => ({ creativeHash: hash, publishedDate: date });

  it('reports only bylines and texts shared by at least two members within 14 days', () => {
    const evidence = describeHardClusterEvidence([
      { advertiserId: 'a', bylineNormalized: 'pj brown', creatives: [ad('x', '2026-11-01'), ad('x', '2026-11-02'), ad('y', '2026-11-01')] },
      { advertiserId: 'b', bylineNormalized: 'pj brown', creatives: [ad('x', '2026-11-10'), ad('y', '2026-12-20')] },
      { advertiserId: 'c', bylineNormalized: 'otro', creatives: [ad('z', '2026-11-01'), ad('z', '2026-11-01')] },
    ]);
    expect(evidence).toEqual({ sharedBylines: ['pj brown'], sharedTexts: 1 });
    expect(formatHardClusterEvidence(evidence)).toBe(
      'mismo financiador declarado (pj brown) y 1 texto idéntico publicado con hasta 14 días de diferencia'
    );
  });
});
