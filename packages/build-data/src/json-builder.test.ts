import { describe, it, expect } from 'vitest';
import {
  getTransparencyUrl,
  getAdSnapshotUrl,
  PLATFORM_PROVINCE_LABELS,
  computeProvinceSpend,
  getAdvertiserSpend,
  findPublishProblems,
  isSamePoliticalSpace,
  isThirdPartySpend,
  computeThirdPartyActors,
  sanitizePublicAdUrl,
  stringifyPublicJson,
  generateDescriptiveClusterLabel,
  findSharedPrefix,
  computeOpacityByForce,
  computeCommercialIntermediaries,
  isCommercialAgencyName,
  normalizeProvinceFromGeo,
  computeExtraterritorialSpend,
  computeEmergingUnlistedTargets,
  normalizeUnlistedTargetName,
  computePaidPollsters,
  cleanSampleQuote,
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

  describe('Sanitización de URLs públicas', () => {
    it('elimina access_token en cualquier posición y conserva el resto de la URL', () => {
      expect(sanitizePublicAdUrl('https://x.com/a?access_token=T')).toBe('https://x.com/a');
      expect(sanitizePublicAdUrl('https://x.com/a?access_token=T&id=1')).toBe('https://x.com/a?id=1');
      expect(sanitizePublicAdUrl('https://x.com/a?id=1&access_token=T&b=2')).toBe('https://x.com/a?id=1&b=2');
      expect(sanitizePublicAdUrl('https://x.com/a?id=1&ACCESS_TOKEN=T#ref')).toBe('https://x.com/a?id=1#ref');
    });

    it('no altera URLs que ya son públicas', () => {
      for (const url of [getTransparencyUrl('meta', '123'), getTransparencyUrl('google', 'AR1')]) {
        expect(sanitizePublicAdUrl(url)).toBe(url);
      }
    });

    it('convierte render_ad de Meta al enlace de la biblioteca pública', () => {
      const expected = 'https://www.facebook.com/ads/library/?id=123';
      const base = 'https://www.facebook.com/ads/archive/render_ad/';
      expect(sanitizePublicAdUrl(`${base}?id=123&access_token=T`)).toBe(expected);
      expect(sanitizePublicAdUrl(`${base}?access_token=T&id=123`)).toBe(expected);
      expect(getAdSnapshotUrl('meta', '123', `${base}?id=123&access_token=T`)).toBe(expected);
    });

    it('sanitiza URLs anidadas al serializar sin tocar otros textos', () => {
      const json = stringifyPublicJson({
        name: 'Nombre & Cía?',
        layer: [{ any_field: 'https://x.com/?access_token=SECRETO&id=1' }],
      });
      expect(json).not.toMatch(/access_token|SECRETO/);
      expect(JSON.parse(json)).toEqual({ name: 'Nombre & Cía?', layer: [{ any_field: 'https://x.com/?id=1' }] });
    });
  });

  describe('Gasto por provincia y ventana', () => {
    it('cubre las 24 jurisdicciones en ambas plataformas y distingue CABA de la provincia', () => {
      for (const labels of Object.values(PLATFORM_PROVINCE_LABELS)) {
        expect(new Set(Object.values(labels)).size).toBe(24);
      }
      expect(PLATFORM_PROVINCE_LABELS.google['Buenos Aires']).toBe('AR-C');
      expect(PLATFORM_PROVINCE_LABELS.meta['Buenos Aires']).toBe('AR-B');
    });

    it('usa solo las filas de la ventana, conserva los rangos y separa lo no asignado', () => {
      const rows = [
        { province_id: 'AR-X', window_days: 7, ars_min: 100, ars_max: 300, usd_min: 1, usd_max: 3 },
        { province_id: 'AR-X', window_days: null, ars_min: 900, ars_max: 1100, usd_min: 9, usd_max: 11 },
        { province_id: null, window_days: 7, ars_min: 50, ars_max: 50, usd_min: 5, usd_max: 5 },
      ];
      const { provinces, unallocated } = computeProvinceSpend(rows, 7);
      expect(provinces).toHaveLength(24);
      expect(provinces[0]).toMatchObject({
        province_id: 'AR-X',
        spend_ars_min: 100,
        spend_ars_max: 300,
        spend_ars_midpoint: 200,
        spend_usd_midpoint: 2,
      });
      expect(provinces[1]!.spend_usd_midpoint).toBe(0);
      expect(unallocated.spend_usd_midpoint).toBe(5);
    });

    it('toma el rango de los avisos, sin estimar: sin avisos en el período devuelve null', () => {
      const spend = new Map([
        ['meta:1|30', { ad_count: 2, ars_min: 100, ars_max: 200, usd_min: 1, usd_max: 2 }],
        ['meta:1|null', { ad_count: 4, ars_min: 500, ars_max: 900, usd_min: 5, usd_max: 9 }],
      ]);
      expect(getAdvertiserSpend('meta:1', 7, spend)).toBeNull();
      expect(getAdvertiserSpend('meta:1', 30, spend)).toMatchObject({ minUsd: 1, maxUsd: 2, usd: 1.5, adCount: 2 });
      expect(getAdvertiserSpend('meta:1', null, spend)).toMatchObject({ minUsd: 5, maxUsd: 9, usd: 7, adCount: 4 });
    });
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
      expect(label).toBe('Red con cuenta oficial: Gobierno de Santa Fe · 3 cuentas');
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
        'Postura similar contra Javier Milei · 2 cuentas'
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
        'Postura similar a favor de Javier Milei · 2 cuentas'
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
        'Pauta sobre Javier Milei · 2 cuentas'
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
        'Pauta sobre Javier Milei · 2 cuentas'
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
        spendRanges: new Map([
          ['google:adv1|null', { ad_count: 100, ars_min: 50000000, ars_max: 70000000, usd_min: 40000, usd_max: 60000 }],
        ]),
      });

      expect(intermediaries).toHaveLength(2);
      expect(intermediaries[0]!.name).toBe('Quarq SAS');
      expect(intermediaries[0]!.total_spend_usd).toBe(50000);
      expect(intermediaries[0]!.spend_min_usd).toBe(40000);
      expect(intermediaries[0]!.spend_max_usd).toBe(60000);
      expect(intermediaries[0]!.ads_count).toBe(100);
      expect(intermediaries[0]!.avg_ticket_usd).toBe(500); // 50000 / 100
      expect(intermediaries[0]!.top_regions).toEqual(['Buenos Aires', 'Córdoba']);
      expect(intermediaries[0]!.official_library_url).toContain('adstransparency.google.com/advertiser/AR123');

      expect(intermediaries[1]!.name).toBe('Green Consult SRL');
      expect(intermediaries[1]!.avg_ticket_usd).toBe(500); // 25000 / 50
      expect(intermediaries[1]!.top_regions).toEqual(['San Juan']);
    });
  });

  describe('Radar de Pauta Extraterritorial (extraterritorial_spend)', () => {
    const mockEntities = [
      { id: 'gobierno-cordoba', name: 'Gobierno de la Provincia de Córdoba' },
      { id: 'maximiliano-pullaro', name: 'Maximiliano Pullaro' },
      { id: 'gobierno-salta', name: 'Gobierno de Salta' },
    ];

    it('calcula gasto local vs extraterritorial a partir de filas agregadas SQL', () => {
      const targetSpendRows = [
        { entity_id: 'gobierno-cordoba', raw_region: 'Córdoba', spend_usd: 60000, spend_ars: 72000000 },
        { entity_id: 'gobierno-cordoba', raw_region: 'Buenos Aires Province', spend_usd: 25000, spend_ars: 30000000 },
        { entity_id: 'gobierno-cordoba', raw_region: 'Santa Fe Province', spend_usd: 15000, spend_ars: 18000000 },
        { entity_id: 'gobierno-cordoba', raw_region: 'Mendoza', spend_usd: 5000, spend_ars: 6000000 },
        // Pullaro (Santa Fe)
        { entity_id: 'maximiliano-pullaro', raw_region: 'Santa Fe', spend_usd: 20000, spend_ars: 24000000 },
        { entity_id: 'maximiliano-pullaro', raw_region: 'Rosario', spend_usd: 10000, spend_ars: 12000000 }, // Localidad de Santa Fe -> local
        { entity_id: 'maximiliano-pullaro', raw_region: 'Buenos Aires', spend_usd: 8000, spend_ars: 9600000 },
        // Salta: gasto total <= 1000 USD -> debe ser filtrado
        { entity_id: 'gobierno-salta', raw_region: 'Salta', spend_usd: 400, spend_ars: 480000 },
        { entity_id: 'gobierno-salta', raw_region: 'Tucuman', spend_usd: 300, spend_ars: 360000 },
      ];

      const res = computeExtraterritorialSpend({
        entities: mockEntities,
        targetSpendRows,
      });

      expect(res).toHaveLength(2);

      // Primer lugar por outside_spend_usd: Córdoba
      const cba = res[0]!;
      expect(cba.entity_id).toBe('gobierno-cordoba');
      expect(cba.home_jurisdiction).toBe('Córdoba');
      expect(cba.local_spend_usd).toBe(60000);
      expect(cba.outside_spend_usd).toBe(45000); // 25k + 15k + 5k
      expect(cba.total_targeted_usd).toBe(105000);
      expect(cba.outside_pct).toBe(42.9); // 45000 / 105000 * 100 = 42.857% -> 42.9%
      expect(cba.top_outside_jurisdictions).toHaveLength(3);
      expect(cba.top_outside_jurisdictions[0]!.province).toBe('Buenos Aires');
      expect(cba.top_outside_jurisdictions[0]!.spend_usd).toBe(25000);
      expect(cba.top_outside_jurisdictions[1]!.province).toBe('Santa Fe');
      expect(cba.top_outside_jurisdictions[2]!.province).toBe('Mendoza');

      // Segundo lugar: Pullaro
      const pullaro = res[1]!;
      expect(pullaro.entity_id).toBe('maximiliano-pullaro');
      expect(pullaro.home_jurisdiction).toBe('Santa Fe');
      expect(pullaro.local_spend_usd).toBe(30000); // 20k (Santa Fe) + 10k (Rosario)
      expect(pullaro.outside_spend_usd).toBe(8000);
      expect(pullaro.total_targeted_usd).toBe(38000);
      expect(pullaro.outside_pct).toBe(21.1); // 8000 / 38000 * 100 = 21.05% -> 21.1%
      expect(pullaro.top_outside_jurisdictions[0]!.province).toBe('Buenos Aires');
    });

    it('calcula gasto extraterritorial desde rawAds en memoria repartiendo proporcionalmente', () => {
      const mockAdvs = [
        { id: 'adv_cba', entityId: 'gobierno-cordoba' },
      ];
      const mockRawAds = [
        {
          id: 'ad1',
          advertiserId: 'adv_cba',
          geoTargetingIncluded: ['Córdoba', 'Buenos Aires'],
          spendRangeMinUsdHistorical: '1000',
          spendRangeMaxUsdHistorical: '3000', // mid 2000 -> 1000 cba, 1000 bsas
          spendRangeMinArs: '1200000',
          spendRangeMaxArs: '3600000',
        },
      ];

      const res = computeExtraterritorialSpend({
        entities: mockEntities,
        advertisers: mockAdvs,
        rawAds: mockRawAds,
      });

      expect(res).toHaveLength(1);
      expect(res[0]!.local_spend_usd).toBe(1000);
      expect(res[0]!.outside_spend_usd).toBe(1000);
      expect(res[0]!.total_targeted_usd).toBe(2000);
      expect(res[0]!.outside_pct).toBe(50);
      expect(res[0]!.top_outside_jurisdictions[0]!.province).toBe('Buenos Aires');
    });
  });

  describe('Radar de Actores Emergentes (emerging_unlisted_targets)', () => {
    it('normaliza nombres y filtra términos genéricos', () => {
      expect(normalizeUnlistedTargetName('Gobierno')).toBeNull();
      expect(normalizeUnlistedTargetName('Argentina')).toBeNull();
      expect(normalizeUnlistedTargetName('Estado')).toBeNull();
      expect(normalizeUnlistedTargetName('Nación')).toBeNull();
      expect(normalizeUnlistedTargetName('Provincia')).toBeNull();
      expect(normalizeUnlistedTargetName('Municipio')).toBeNull();
      expect(normalizeUnlistedTargetName('unlisted_target')).toBeNull();
      expect(normalizeUnlistedTargetName('Gobierno Nacional')).toBeNull();

      expect(normalizeUnlistedTargetName('Miguel Siciliano')).toBe('Miguel Siciliano');
      expect(normalizeUnlistedTargetName('Mayra Mendoza')).toBe('Mayra Mendoza');
      expect(normalizeUnlistedTargetName('EPEC')).toBe('EPEC');
    });

    it('agrega menciones, gasto estimado, postura dominante y páginas financiadoras', () => {
      const classifications = [
        {
          rawAdId: 'ad1',
          unlistedTargetsJson: [
            { name: 'Miguel Siciliano', stance: 'for' as const },
            { name: 'Gobierno', stance: 'for' as const }, // genérico, descartado
          ],
        },
        {
          rawAdId: 'ad2',
          unlistedTargetsJson: [
            { name: 'miguel siciliano', stance: 'for' as const }, // misma entidad sin tildes/mayúsculas
          ],
        },
        {
          rawAdId: 'ad3',
          unlistedTargetsJson: [
            { name: 'Mayra Mendoza', stance: 'against' as const },
          ],
        },
      ];

      const rawAdMap = new Map([
        ['ad1', { advertiserId: 'adv1', spendRangeMinUsdHistorical: '1000', spendRangeMaxUsdHistorical: '1000', spendRangeMinArs: '1200000', spendRangeMaxArs: '1200000' }],
        ['ad2', { advertiserId: 'adv2', spendRangeMinUsdHistorical: '2000', spendRangeMaxUsdHistorical: '2000', spendRangeMinArs: '2400000', spendRangeMaxArs: '2400000' }],
        ['ad3', { advertiserId: 'adv3', spendRangeMinUsdHistorical: '1500', spendRangeMaxUsdHistorical: '1500', spendRangeMinArs: '1800000', spendRangeMaxArs: '1800000' }],
      ]);

      const advMap = new Map([
        ['adv1', { name: 'Página Córdoba' }],
        ['adv2', { name: 'Diario Regional' }],
        ['adv3', { name: 'Quilmes Alerta' }],
      ]);

      const res = computeEmergingUnlistedTargets({
        classifications,
        rawAdMap,
        advMap,
      });

      expect(res).toHaveLength(2);

      // Top 1: Miguel Siciliano (1000 + 2000 = 3000 USD)
      expect(res[0]!.name).toBe('Miguel Siciliano');
      expect(res[0]!.ads_count).toBe(2);
      expect(res[0]!.estimated_spend_usd).toBe(3000);
      expect(res[0]!.dominant_stance).toBe('for');
      expect(res[0]!.top_advertisers).toHaveLength(2);
      expect(res[0]!.top_advertisers).toContain('Diario Regional');
      expect(res[0]!.top_advertisers).toContain('Página Córdoba');

      // Top 2: Mayra Mendoza (1500 USD, against)
      expect(res[1]!.name).toBe('Mayra Mendoza');
      expect(res[1]!.ads_count).toBe(1);
      expect(res[1]!.estimated_spend_usd).toBe(1500);
      expect(res[1]!.dominant_stance).toBe('against');
      expect(res[1]!.top_advertisers).toEqual(['Quilmes Alerta']);
    });
  });

  describe('Monitor de Encuestas y Sondeos Pagos (paid_pollsters)', () => {
    it('limpia citas textuales adecuadamente y respeta el límite de 140 caracteres', () => {
      expect(cleanSampleQuote(null)).toBe('Estudio de opinión pública y sondeos digitales');
      expect(cleanSampleQuote('   Texto breve   ')).toBe('Texto breve');
      const longQuote = 'A'.repeat(200);
      const cleaned = cleanSampleQuote(longQuote);
      expect(cleaned.length).toBeLessThanOrEqual(140);
      expect(cleaned.endsWith('...')).toBe(true);
    });

    it('identifica consultoras de opinión pública por nombre, byline o topic de anuncios', () => {
      const mockAdvs = [
        {
          id: 'meta:pollster1',
          platform: 'meta',
          platformId: '390413604148505',
          name: 'Encuestar',
          byline: 'Estudios Digitales',
          isOfficial: false,
          totalCreatives: 150,
          spendUsd: '18000',
          spendArs: '21600000',
        },
        {
          id: 'google:pollster2',
          platform: 'google',
          platformId: 'AR16562',
          name: 'GEA CONSULTORA',
          byline: null,
          isOfficial: false,
          totalCreatives: 30,
          spendUsd: '10000',
          spendArs: '12000000',
        },
        {
          id: 'meta:pollster3',
          platform: 'meta',
          platformId: '792166',
          name: 'QOpinion',
          byline: null,
          isOfficial: false,
          totalCreatives: 50,
          spendUsd: '8000',
          spendArs: '9600000',
        },
        {
          id: 'meta:regular_adv',
          platform: 'meta',
          platformId: '999999',
          name: 'Zapatillas Deportivas',
          byline: null,
          isOfficial: false,
          totalCreatives: 10,
          spendUsd: '5000',
          spendArs: '6000000',
        },
        {
          id: 'meta:official_gov',
          platform: 'meta',
          platformId: '111111',
          name: 'Gobierno de la Provincia de Córdoba',
          byline: 'Consultora de Prensa',
          isOfficial: true, // Oficial, debe ser descartado
          totalCreatives: 200,
          spendUsd: '50000',
          spendArs: '60000000',
        },
      ];

      const pollsterQuotesMap = new Map([
        ['meta:pollster1', '¿Cómo ves el rumbo económico del país? Respondé la encuesta.'],
        ['google:pollster2', 'Sondeo de percepción ciudadana en grandes centros urbanos.'],
      ]);

      const res = computePaidPollsters({
        advertisers: mockAdvs,
        pollsterQuotesMap,
      });

      expect(res).toHaveLength(3);
      expect(res[0]!.name).toBe('Encuestar');
      expect(res[0]!.total_spend_usd).toBe(18000);
      expect(res[0]!.ads_count).toBe(150);
      expect(res[0]!.sample_quote).toContain('¿Cómo ves el rumbo económico');
      expect(res[0]!.official_library_url).toContain('390413604148505');

      expect(res[1]!.name).toBe('GEA CONSULTORA');
      expect(res[1]!.platform).toBe('google');
      expect(res[1]!.total_spend_usd).toBe(10000);
      expect(res[1]!.sample_quote).toContain('Sondeo de percepción ciudadana');

      expect(res[2]!.name).toBe('QOpinion');
      expect(res[2]!.sample_quote).toBe('Estudio de opinión pública y sondeos digitales');
    });
  });
});

describe('findPublishProblems', () => {
  const stats = (mid: number) => ({
    spend_ars_min: 0, spend_ars_max: 0, spend_ars_midpoint: 0,
    spend_usd_min: mid * 0.8, spend_usd_max: mid * 1.2, spend_usd_midpoint: mid,
    unverified_spend_ars_midpoint: 0, unverified_spend_usd_midpoint: mid / 2,
    total_ads: 100, total_creatives: 100,
  });
  const provinces = (mid: number) =>
    computeProvinceSpend(
      [{ province_id: 'AR-X', window_days: null, ars_min: 0, ars_max: 0, usd_min: mid, usd_max: mid }],
      null
    );
  const cov = (mid: number) => ({ classified_ads: 10, total_ads: 100, classified_usd: mid / 4, meta_usd: mid / 2, total_usd: mid });
  const build = () => ({
    windows: { '7d': stats(1000), '30d': stats(2000), '90d': stats(3000), all: stats(4000) },
    provinces: { '7d': provinces(1000), '30d': provinces(2000), '90d': provinces(3000), all: provinces(4000) },
    coverage: { '7d': cov(1000), '30d': cov(2000), '90d': cov(3000), all: cov(4000) },
  });

  it('accepts consistent figures', () => {
    expect(findPublishProblems(build())).toEqual([]);
  });

  it('flags totals that do not match the provinces, shrinking windows and impossible coverage', () => {
    const territorial = build();
    territorial.provinces['30d'] = provinces(1500);
    expect(findPublishProblems(territorial)).toHaveLength(1);

    const shrinking = build();
    shrinking.windows.all = stats(2500);
    shrinking.provinces.all = provinces(2500);
    expect(findPublishProblems(shrinking).join()).toContain('período más corto');

    const coverage = build();
    coverage.coverage.all.classified_ads = 101;
    expect(findPublishProblems(coverage).join()).toContain('lo clasificado supera');
  });

  it('flags an empty database', () => {
    const empty = build();
    empty.windows.all.total_ads = 0;
    expect(findPublishProblems(empty).join()).toContain('no devolvió avisos');
  });
});

describe('isSamePoliticalSpace', () => {
  const parents: Record<string, string> = { milei: 'lla', karina: 'lla' };
  const parentOf = (id: string) => parents[id];

  it('joins an entity with itself, its space and its siblings only', () => {
    expect(isSamePoliticalSpace('gobierno-cordoba', 'gobierno-cordoba', parentOf)).toBe(true);
    expect(isSamePoliticalSpace('milei', 'lla', parentOf)).toBe(true);
    expect(isSamePoliticalSpace('milei', 'karina', parentOf)).toBe(true);
    expect(isSamePoliticalSpace('milei', 'gobierno-cordoba', parentOf)).toBe(false);
  });
});

describe('computeThirdPartyActors', () => {
  const entities = new Map([
    ['milei', { name: 'Milei', parent_entity_id: 'lla', governs_entity_id: 'nacion' }],
    ['lla', { name: 'LLA' }],
    ['nacion', { name: 'Nación' }],
    ['cristina', { name: 'Cristina' }],
    ['faro', { name: 'Fundación Faro' }],
  ]);
  const ad = (entity_id: string, stance: string | null, usd: number, advertiser_entity_id: string | null = null) => ({
    entity_id,
    stance,
    advertiser_entity_id,
    ars_min: 0,
    ars_max: 0,
    usd_min: usd,
    usd_max: usd * 3,
  });

  it('merges who governs with the government and keeps the three stances apart', () => {
    const rows = computeThirdPartyActors(
      [ad('milei', 'against', 10), ad('nacion', 'against', 5), ad('nacion', 'neutral', 50), ad('cristina', 'for', 20)],
      entities
    );
    expect(rows.map((r) => r.id)).toEqual(['nacion', 'cristina']);
    expect(rows[0]!.members.map((m) => m.entity_id)).toEqual(['milei', 'nacion']);
    expect(rows[0]!.against).toMatchObject({ usd_min: 15, usd_max: 45, usd_midpoint: 30, ad_count: 2 });
    expect(rows[0]!.neutral.usd_midpoint).toBe(100);
    expect(rows[1]!.for.usd_midpoint).toBe(40);
  });

  it('excludes spend by the actor, its space and the government it heads', () => {
    const linksOf = (id: string) => entities.get(id);
    expect(isThirdPartySpend('nacion', 'milei', linksOf)).toBe(false);
    expect(isThirdPartySpend('lla', 'milei', linksOf)).toBe(false);
    expect(isThirdPartySpend('faro', 'cristina', linksOf)).toBe(true);
    expect(isThirdPartySpend(null, 'milei', linksOf)).toBe(true);
    expect(computeThirdPartyActors([ad('milei', 'against', 10, 'nacion')], entities)).toEqual([]);
  });
});
