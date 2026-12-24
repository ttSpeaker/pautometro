import { describe, it, expect } from 'vitest';
import {
  getTransparencyUrl,
  getAdSnapshotUrl,
  generateDescriptiveClusterLabel,
  findSharedPrefix,
} from './json-builder.js';
import { rawAdsScalarColumns } from '@gastos/db/schema';

describe('Build Data Network & Aggregation Optimization', () => {
  it('excludes rawPayload from scalar projections to avoid Neon egress spikes', () => {
    expect('rawPayload' in rawAdsScalarColumns).toBe(false);
    expect(rawAdsScalarColumns.id).toBeDefined();
    expect(rawAdsScalarColumns.platform).toBeDefined();
    expect(rawAdsScalarColumns.advertiserId).toBeDefined();
    expect(rawAdsScalarColumns.spendRangeMinArs).toBeDefined();
    expect(rawAdsScalarColumns.spendRangeMaxArs).toBeDefined();
  });

  it('generates correct Meta and Google transparency URLs', () => {
    const metaUrl = getTransparencyUrl('meta', '123456');
    expect(metaUrl).toContain('view_all_page_id=123456');

    const googleUrl = getTransparencyUrl('google', 'AR-G-987');
    expect(googleUrl).toContain('adstransparency.google.com/advertiser/AR-G-987');
  });

  it('generates correct snapshot URLs for classified ads', () => {
    const metaSnapshot = getAdSnapshotUrl('meta', 'ad_meta_1');
    expect(metaSnapshot).toBe('https://www.facebook.com/ads/library/?id=ad_meta_1');

    const googleSnapshot = getAdSnapshotUrl('google', 'ad_google_1');
    expect(googleSnapshot).toBe('https://adstransparency.google.com/creative/ad_google_1?region=AR');

    const customUrl = getAdSnapshotUrl('meta', 'ad_meta_2', 'https://custom.url/ad');
    expect(customUrl).toBe('https://custom.url/ad');
  });

  describe('Descriptive Cluster Naming', () => {
    it('names cluster after official member when present', () => {
      const cluster = {
        id: 'cluster:1',
        members: [
          { name: 'Obras de Santa Fe', is_official: false, spend_usd_midpoint: 400 },
          { name: 'Gobierno de Santa Fe', is_official: true, spend_usd_midpoint: 58000 },
          { name: 'Lisandro Enrico', is_official: false, spend_usd_midpoint: 5400 },
        ],
      };
      const label = generateDescriptiveClusterLabel(cluster, 'a');
      expect(label).toBe('Red vinculada a Gobierno de Santa Fe · 3 cuentas');
    });

    it('names cluster with shared multi-word prefix', () => {
      const cluster = {
        id: 'cluster:2',
        members: [
          { name: 'Argentina Informa Salta', spend_usd_midpoint: 1000 },
          { name: 'Argentina Informa Tierra del Fuego', spend_usd_midpoint: 800 },
          { name: 'Argentina Informa Chaco', spend_usd_midpoint: 600 },
        ],
      };
      const label = generateDescriptiveClusterLabel(cluster, 'a');
      expect(label).toBe('Red «Argentina Informa» · 3 páginas');
    });

    it('names Layer C cluster with target entity and stance', () => {
      const clusterAgainst = {
        id: 'cluster:3',
        primary_stance: 'against',
        metrics: { entity_id: 'javier-milei', entity_name: 'Javier Milei' },
        members: [
          { name: 'Basta Milei', spend_usd_midpoint: 5000 },
          { name: 'Unidos contra Milei', spend_usd_midpoint: 3000 },
        ],
      };
      expect(generateDescriptiveClusterLabel(clusterAgainst, 'c')).toBe(
        'Red coordinada contra Javier Milei · 2 páginas'
      );

      const clusterFor = {
        id: 'cluster:4',
        primary_stance: 'for',
        metrics: { entity_id: 'javier-milei', entity_name: 'Javier Milei' },
        members: [
          { name: 'Fuerza Milei', spend_usd_midpoint: 4000 },
          { name: 'Leones de la Libertad', spend_usd_midpoint: 2000 },
        ],
      };
      expect(generateDescriptiveClusterLabel(clusterFor, 'c')).toBe(
        'Red coordinada a favor de Javier Milei · 2 páginas'
      );

      const clusterNeutral = {
        id: 'cluster:5',
        primary_stance: 'neutral',
        metrics: { entity_id: 'javier-milei', entity_name: 'Javier Milei' },
        members: [
          { name: 'Noticias Federales', spend_usd_midpoint: 3000 },
          { name: 'El Diario Web', spend_usd_midpoint: 1000 },
        ],
      };
      expect(generateDescriptiveClusterLabel(clusterNeutral, 'c')).toBe(
        'Red coordinada vinculada a Javier Milei · 2 páginas'
      );

      const clusterMixed = {
        id: 'cluster:6',
        primary_stance: 'mixed',
        label: 'Bloque coordinado no oficial #02 · 2 cuentas · 89% del gasto sobre Javier Milei',
        metrics: { entity_id: 'javier-milei', entity_name: 'Javier Milei' },
        members: [
          { name: 'Explanans', spend_usd_midpoint: 3000 },
          { name: 'La calle dice', spend_usd_midpoint: 1000 },
        ],
      };
      expect(generateDescriptiveClusterLabel(clusterMixed, 'c')).toBe(
        'Red coordinada vinculada a Javier Milei · 2 páginas'
      );
    });

    it('names cluster by top 2 spenders when no official member or prefix', () => {
      const cluster = {
        id: 'cluster:4',
        members: [
          { name: 'Diario de Actualidad', spend_usd_midpoint: 19621 },
          { name: 'Gaceta Santafesina', spend_usd_midpoint: 22479 },
          { name: 'Contexto Santa Fe', spend_usd_midpoint: 2127 },
          { name: 'El Nacional Informa', spend_usd_midpoint: 184 },
        ],
      };
      const label = generateDescriptiveClusterLabel(cluster, 'a');
      expect(label).toBe('Red Gaceta Santafesina y Diario de Actualidad · 4 cuentas');
    });

    it('detects shared prefixes correctly', () => {
      expect(findSharedPrefix(['Argentina Informa Salta', 'Argentina Informa Jujuy'])).toBe('Argentina Informa');
      expect(findSharedPrefix(['Escobar Ahora', 'Escobar Al Día', 'Escobar Noticias'])).toBe('Escobar');
      expect(findSharedPrefix(['Página A', 'Página B'])).toBeNull();
    });
  });
});
