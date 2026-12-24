import { describe, it, expect } from 'vitest';
import {
  getTransparencyUrl,
  getAdSnapshotUrl,
  generateDescriptiveClusterLabel,
  findSharedPrefix,
  computeOpacityByForce,
  computeCommercialIntermediaries,
  isCommercialAgencyName,
  normalizeProvinceFromGeo,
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

  describe('Índice de Opacidad por Espacio Político (computeOpacityByForce)', () => {
    const mockEntities = [
      { id: 'la-libertad-avanza', name: 'La Libertad Avanza' },
      { id: 'javier-milei', parent_entity_id: 'la-libertad-avanza', name: 'Javier Milei' },
      { id: 'fuerza-patria', name: 'Fuerza Patria (ex Unión por la Patria)' },
      { id: 'axel-kicillof', parent_entity_id: 'fuerza-patria', name: 'Axel Kicillof' },
      { id: 'provincias-unidas', name: 'Provincias Unidas' },
      { id: 'pro', name: 'PRO (Propuesta Republicana)' },
      { id: 'ucr', name: 'Unión Cívica Radical' },
      { id: 'frente-de-izquierda', name: 'Frente de Izquierda y de Trabajadores - Unidad' },
    ];

    const mockAdvertisers = [
      // Oficial LLA
      { id: 'adv_lla_official', entityId: 'la-libertad-avanza', isOfficial: true, spendUsd: '100000', spendArs: '120000000' },
      { id: 'adv_milei_official', entityId: 'javier-milei', isOfficial: true, spendUsd: '50000', spendArs: '60000000' },
      // Oficial Fuerza Patria
      { id: 'adv_fp_official', entityId: 'fuerza-patria', isOfficial: true, spendUsd: '200000', spendArs: '240000000' },
      // Terceros no verificados
      { id: 'adv_unverified_1', isOfficial: false, spendUsd: '30000', spendArs: '36000000' },
      { id: 'adv_unverified_2', isOfficial: false, spendUsd: '20000', spendArs: '24000000' },
    ];

    const mockClassifications = [
      // Anuncios oficiales clasificados
      { rawAdId: 'ad_lla_off', entityId: 'la-libertad-avanza', stance: 'for' },
      { rawAdId: 'ad_milei_off', entityId: 'javier-milei', stance: 'for' },
      { rawAdId: 'ad_fp_off', entityId: 'fuerza-patria', stance: 'for' },
      // Tercero pautando a favor de Javier Milei (hijo de LLA)
      { rawAdId: 'ad_1', entityId: 'javier-milei', stance: 'for' },
      // Tercero pautando en contra de La Libertad Avanza
      { rawAdId: 'ad_2', entityId: 'la-libertad-avanza', stance: 'against' },
      // Tercero pautando en contra de Axel Kicillof (hijo de Fuerza Patria)
      { rawAdId: 'ad_3', entityId: 'axel-kicillof', stance: 'against' },
    ];

    const mockRawAdMap = new Map<
      string,
      {
        advertiserId: string;
        spendRangeMinUsdHistorical: string | null;
        spendRangeMaxUsdHistorical: string | null;
        spendRangeMinArs: string | null;
        spendRangeMaxArs: string | null;
      }
    >([
      [
        'ad_lla_off',
        {
          advertiserId: 'adv_lla_official',
          spendRangeMinUsdHistorical: '100000',
          spendRangeMaxUsdHistorical: '100000',
          spendRangeMinArs: '120000000',
          spendRangeMaxArs: '120000000',
        },
      ],
      [
        'ad_milei_off',
        {
          advertiserId: 'adv_milei_official',
          spendRangeMinUsdHistorical: '50000',
          spendRangeMaxUsdHistorical: '50000',
          spendRangeMinArs: '60000000',
          spendRangeMaxArs: '60000000',
        },
      ],
      [
        'ad_fp_off',
        {
          advertiserId: 'adv_fp_official',
          spendRangeMinUsdHistorical: '200000',
          spendRangeMaxUsdHistorical: '200000',
          spendRangeMinArs: '240000000',
          spendRangeMaxArs: '240000000',
        },
      ],
      [
        'ad_1',
        {
          advertiserId: 'adv_unverified_1',
          spendRangeMinUsdHistorical: '10000',
          spendRangeMaxUsdHistorical: '10000',
          spendRangeMinArs: '12000000',
          spendRangeMaxArs: '12000000',
        },
      ],
      [
        'ad_2',
        {
          advertiserId: 'adv_unverified_2',
          spendRangeMinUsdHistorical: '15000',
          spendRangeMaxUsdHistorical: '15000',
          spendRangeMinArs: '18000000',
          spendRangeMaxArs: '18000000',
        },
      ],
      [
        'ad_3',
        {
          advertiserId: 'adv_unverified_1',
          spendRangeMinUsdHistorical: '8000',
          spendRangeMaxUsdHistorical: '8000',
          spendRangeMinArs: '9600000',
          spendRangeMaxArs: '9600000',
        },
      ],
    ]);

    it('consolida entidades hijas en su espacio político y calcula opacidad correctamente', () => {
      const result = computeOpacityByForce({
        entities: mockEntities,
        advertisers: mockAdvertisers,
        classifications: mockClassifications,
        rawAdMap: mockRawAdMap,
      });

      expect(result).toHaveLength(6);

      // LLA: 100k + 50k (Milei) oficial clasificado = 150.000 USD
      // Terceros a favor: ad_1 (10.000 USD)
      // Terceros en contra: ad_2 (15.000 USD)
      // Unverified = 25.000 USD
      // Total = 175.000 USD
      // Opacidad de apoyo: 10.000 / (150.000 + 10.000) = 6.25% -> 6.3%
      const lla = result.find((f) => f.force_id === 'la-libertad-avanza')!;
      expect(lla).toBeDefined();
      expect(lla.official_spend_usd).toBe(150000);
      expect(lla.classified_official_spend_usd).toBe(150000);
      expect(lla.third_party_for_usd).toBe(10000);
      expect(lla.third_party_against_usd).toBe(15000);
      expect(lla.unverified_spend_usd).toBe(25000);
      expect(lla.total_spend_usd).toBe(175000);
      expect(lla.opacity_pct).toBe(6.3);
      expect(lla.support_opacity_pct).toBe(6.3);

      // Fuerza Patria: 200k oficial clasificado
      // Terceros a favor: 0 USD
      // Terceros en contra: ad_3 (8.000 USD sobre Kicillof)
      // Total = 208.000 USD
      // Opacidad de apoyo: 0 / (200.000 + 0) = 0%
      const fp = result.find((f) => f.force_id === 'fuerza-patria')!;
      expect(fp).toBeDefined();
      expect(fp.official_spend_usd).toBe(200000);
      expect(fp.classified_official_spend_usd).toBe(200000);
      expect(fp.third_party_for_usd).toBe(0);
      expect(fp.third_party_against_usd).toBe(8000);
      expect(fp.unverified_spend_usd).toBe(8000);
      expect(fp.total_spend_usd).toBe(208000);
      expect(fp.opacity_pct).toBe(0);
      expect(fp.support_opacity_pct).toBe(0);

      // Orden descendente por inversión total del ecosistema
      expect(result[0]!.force_id).toBe('fuerza-patria'); // 208k
      expect(result[1]!.force_id).toBe('la-libertad-avanza'); // 175k
    });

    it('reporta pauta en contra por separado sin sumarla como opacidad de apoyo', () => {
      const result = computeOpacityByForce({
        entities: mockEntities,
        advertisers: mockAdvertisers,
        classifications: mockClassifications,
        rawAdMap: mockRawAdMap,
      });

      const lla = result.find((f) => f.force_id === 'la-libertad-avanza')!;
      expect(lla.third_party_against_usd).toBe(15000);
      // Denominador homogéneo de apoyo: 150k oficial + 10k a favor. La pauta en contra no infla la opacidad de apoyo.
      expect(lla.support_opacity_pct).toBe(6.3);
    });
  });

  describe('Dossier de Agencias e Intermediarios Comerciales (computeCommercialIntermediaries)', () => {
    it('identifica firmas comerciales por razón social excluyendo entidades no comerciales', () => {
      expect(isCommercialAgencyName('Quarq SAS')).toBe(true);
      expect(isCommercialAgencyName('Green Consult SRL')).toBe(true);
      expect(isCommercialAgencyName('Hacemos Media')).toBe(true);
      expect(isCommercialAgencyName('25WATTS S.A.')).toBe(true);
      expect(isCommercialAgencyName('Iprospect Media S.A')).toBe(true);
      expect(isCommercialAgencyName('Performance Online')).toBe(true);
      expect(isCommercialAgencyName('Performance Online S.A.')).toBe(true);

      // Exclusiones explícitas
      expect(isCommercialAgencyName('Fundación La Libertad S.A.')).toBe(false);
      expect(isCommercialAgencyName('Asociación Civil Media')).toBe(false);
      expect(isCommercialAgencyName('Sindicato de Prensa SRL')).toBe(false);
      expect(isCommercialAgencyName('Cooperativa de Trabajo Consult')).toBe(false);
    });

    it('normaliza nombres de provincias desde datos geográficos', () => {
      expect(normalizeProvinceFromGeo('Buenos Aires Province')).toBe('Buenos Aires');
      expect(normalizeProvinceFromGeo('Cordoba Province')).toBe('Córdoba');
      expect(normalizeProvinceFromGeo('San Juan Province')).toBe('San Juan');
      expect(normalizeProvinceFromGeo('AR-B')).toBe('Buenos Aires');
      expect(normalizeProvinceFromGeo('La Plata')).toBe('Buenos Aires');
      expect(normalizeProvinceFromGeo('Rosario')).toBe('Santa Fe');
      expect(normalizeProvinceFromGeo('Río Cuarto')).toBe('Córdoba');
      expect(normalizeProvinceFromGeo('Ciudad Autónoma de Buenos Aires')).toBe('CABA');
      expect(normalizeProvinceFromGeo('Tierra del Fuego, Antártida e Islas del Atlántico Sur')).toBe('Tierra del Fuego');
      expect(normalizeProvinceFromGeo('Argentina')).toBeNull();
      expect(normalizeProvinceFromGeo('AR')).toBeNull();
    });

    it('deduplica localidades dentro de una misma provincia e incorpora Performance Online', () => {
      const mockAdvs = [
        {
          id: 'meta:perf_online',
          platform: 'meta',
          platformId: 'PO123',
          name: 'Performance Online',
          isOfficial: false,
          totalCreatives: 40,
          spendUsd: '20000',
          spendArs: '24000000',
          regions: ['La Plata', 'Mar del Plata', 'Bahía Blanca', 'Buenos Aires Province'],
        },
      ];

      const intermediaries = computeCommercialIntermediaries({
        advertisers: mockAdvs,
      });

      expect(intermediaries).toHaveLength(1);
      expect(intermediaries[0]!.name).toBe('Performance Online');
      expect(intermediaries[0]!.top_regions).toEqual(['Buenos Aires']);
    });

    it('calcula métricas de intermediarios: ticket promedio, rangos y top regiones', () => {
      const mockAdvs = [
        {
          id: 'google:adv1',
          platform: 'google',
          platformId: 'AR123',
          name: 'Quarq SAS',
          isOfficial: false,
          totalCreatives: 100,
          spendUsd: '50000',
          spendArs: '60000000',
          regions: ['Buenos Aires Province', 'Cordoba Province'],
        },
        {
          id: 'google:adv2',
          platform: 'google',
          platformId: 'AR456',
          name: 'Green Consult SRL',
          isOfficial: false,
          totalCreatives: 50,
          spendUsd: '25000',
          spendArs: '30000000',
          regions: ['AR-J'],
        },
        {
          id: 'google:adv_official',
          platform: 'google',
          platformId: 'AR789',
          name: 'Gobierno SRL', // Es oficial, debe descartarse
          isOfficial: true,
          totalCreatives: 10,
          spendUsd: '10000',
          spendArs: '12000000',
        },
      ];

      const intermediaries = computeCommercialIntermediaries({
        advertisers: mockAdvs,
      });

      expect(intermediaries).toHaveLength(2);
      expect(intermediaries[0]!.name).toBe('Quarq SAS');
      expect(intermediaries[0]!.total_spend_usd).toBe(50000);
      expect(intermediaries[0]!.spend_min_usd).toBe(45000);
      expect(intermediaries[0]!.spend_max_usd).toBe(55000);
      expect(intermediaries[0]!.ads_count).toBe(100);
      expect(intermediaries[0]!.avg_ticket_usd).toBe(500); // 50000 / 100
      expect(intermediaries[0]!.top_regions).toEqual(['Buenos Aires', 'Córdoba']);
      expect(intermediaries[0]!.official_library_url).toContain('adstransparency.google.com/advertiser/AR123');

      expect(intermediaries[1]!.name).toBe('Green Consult SRL');
      expect(intermediaries[1]!.avg_ticket_usd).toBe(500); // 25000 / 50
      expect(intermediaries[1]!.top_regions).toEqual(['San Juan']);
    });
  });
});
