import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Load .env
const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(process.cwd(), '../.env'),
];
for (const cand of envCandidates) {
  if (fs.existsSync(cand)) {
    dotenv.config({ path: cand, override: true });
    break;
  }
}

import { getDb } from '@gastos/db/client';
import { advertisers, rawAds } from '@gastos/db/schema';
import {
  normalizeByline,
  inferAdvertiserRule,
  entitiesArraySchema,
  type EntityData,
} from '@gastos/shared';
import { MetaAdsClient, DEFAULT_META_FIELDS } from '../meta/client.js';
import type { MetaAdItem } from '../meta/types.js';
import { FxService } from '../fx/fx-service.js';
import { ArgentinaDatosProvider } from '../fx/argentina-datos.js';

export function loadCatalogEntitiesForIngest(): EntityData[] {
  const candidates = [
    path.resolve(process.cwd(), 'data/entities.json'),
    path.resolve(process.cwd(), '../../data/entities.json'),
    path.resolve(process.cwd(), '../data/entities.json'),
  ];
  const p = candidates.find((cand) => fs.existsSync(cand));
  if (!p) return [];
  try {
    const raw = fs.readFileSync(p, 'utf-8');
    const json = JSON.parse(raw);
    return entitiesArraySchema.parse(json);
  } catch {
    return [];
  }
}

export function loadSearchKeywords(): string[] {
  const candidates = [
    path.resolve(process.cwd(), 'data/keywords.json'),
    path.resolve(process.cwd(), '../../data/keywords.json'),
    path.resolve(process.cwd(), '../data/keywords.json'),
  ];
  const p = candidates.find((cand) => fs.existsSync(cand));
  if (!p) return ['Milei', 'Massa', 'Bullrich', 'Kicillof', 'Elecciones 2023'];
  try {
    const raw = fs.readFileSync(p, 'utf-8');
    return JSON.parse(raw) as string[];
  } catch {
    return ['Milei', 'Massa', 'Bullrich', 'Kicillof', 'Elecciones 2023'];
  }
}

export async function runMetaSampleIngestion(options?: {
  limit?: number;
  client?: MetaAdsClient;
  fxService?: FxService;
}): Promise<{
  advertisersSaved: number;
  adsSaved: number;
  adsProcessed: number;
}> {
  const token = process.env['META_ACCESS_TOKEN'];
  if (!token) {
    throw new Error('META_ACCESS_TOKEN no está definido en el entorno.');
  }

  const limit = options?.limit ?? parseInt(process.env['META_INGEST_LIMIT'] || '60', 10);
  const client = options?.client ?? new MetaAdsClient({ accessToken: token });

  // Initialize FX service
  let fx = options?.fxService;
  if (!fx) {
    fx = new FxService();
    try {
      const argentinaDatos = new ArgentinaDatosProvider();
      const fetchedRates = await argentinaDatos.fetchHistoricalRates('2022-01-01');
      fx.addRates(fetchedRates);
    } catch {
      // Continue with whatever rates are available or fallback
    }
    try {
      await fx.syncToDatabase();
    } catch {
      // If DB sync fails or table already filled, continue
    }
  }

  const entitiesList = loadCatalogEntitiesForIngest();
  const keywords = loadSearchKeywords();
  const db = getDb();

  const collectedAds = new Map<string, MetaAdItem>();

  console.log(`Iniciando búsqueda en Meta Ad Library API (hasta ${limit} anuncios)...`);

  for (const term of keywords) {
    if (collectedAds.size >= limit) break;

    try {
      const page = await client.getAdsPage({
        searchTerms: term,
        adReachedCountries: ['AR'],
        adType: 'POLITICAL_AND_ISSUE_ADS',
        fields: DEFAULT_META_FIELDS,
        limit: Math.min(30, limit - collectedAds.size),
      });

      if (page.data && page.data.length > 0) {
        for (const item of page.data) {
          collectedAds.set(item.id, item);
          if (collectedAds.size >= limit) break;
        }
      }
    } catch (err) {
      console.warn(`[Meta Search] Error consultando término "${term}":`, err instanceof Error ? err.message : err);
    }
  }

  console.log(`Anuncios únicos recuperados de Meta: ${collectedAds.size}`);

  let advertisersSaved = 0;
  let adsSaved = 0;

  for (const item of collectedAds.values()) {
    // 1. Resolve advertiser entity match
    let entityId: string | null = null;
    let isOfficial = false;
    let matchSource: 'verified' | 'rule' | null = null;
    let inferredType: 'state_org' | 'party' | 'media' | 'agency' | null = null;

    // Check verified match
    for (const ent of entitiesList) {
      const accounts = Array.isArray(ent.official_accounts)
        ? ent.official_accounts
        : [
            ...(ent.official_accounts?.meta ?? []),
            ...(ent.official_accounts?.google ?? []),
          ];

      if (accounts.includes(item.page_id) || accounts.includes(item.page_name)) {
        entityId = ent.id;
        isOfficial = true;
        matchSource = 'verified';
        break;
      }
    }

    // If not verified, try deterministic rule inference
    if (!isOfficial) {
      const rule = inferAdvertiserRule(item.page_name, item.bylines ?? null, entitiesList);
      if (rule && (rule.entityId || rule.matchSource === 'rule')) {
        entityId = rule.entityId;
        matchSource = 'rule';
        inferredType = rule.inferredType;
        isOfficial = false;
      }
    }

    const bylineNorm = item.bylines ? normalizeByline(item.bylines) : null;
    const advertiserDbId = `meta:${item.page_id}`;

    // Upsert advertiser
    await db
      .insert(advertisers)
      .values({
        id: advertiserDbId,
        platform: 'meta',
        platformId: item.page_id,
        name: item.page_name,
        byline: item.bylines ?? null,
        bylineNormalized: bylineNorm,
        entityId,
        isOfficial,
        matchSource,
        inferredType,
        spendUsd: '0',
        spendArs: '0',
        firstSeen: item.ad_delivery_start_time ? new Date(item.ad_delivery_start_time) : new Date(),
        lastSeen: item.ad_delivery_stop_time ? new Date(item.ad_delivery_stop_time) : new Date(),
      })
      .onConflictDoUpdate({
        target: [advertisers.platform, advertisers.platformId],
        set: {
          name: item.page_name,
          byline: item.bylines ?? null,
          bylineNormalized: bylineNorm,
          ...(matchSource === 'verified'
            ? { entityId, isOfficial: true, matchSource: 'verified' }
            : {}),
          lastSeen: item.ad_delivery_stop_time ? new Date(item.ad_delivery_stop_time) : new Date(),
          updatedAt: new Date(),
        },
      });

    advertisersSaved++;

    // 2. Normalize and upsert raw_ad
    const normalized = client.normalizeAd(item, fx, 'mep');

    const spendMinArs = normalized.spendRangeMinArs !== undefined ? normalized.spendRangeMinArs.toFixed(2) : null;
    const spendMaxArs = normalized.spendRangeMaxArs !== undefined ? normalized.spendRangeMaxArs.toFixed(2) : null;
    const spendMinUsd = normalized.spendRangeMinUsd !== undefined ? normalized.spendRangeMinUsd.toFixed(2) : null;
    const spendMaxUsd = normalized.spendRangeMaxUsd !== undefined ? normalized.spendRangeMaxUsd.toFixed(2) : null;
    const spendMinUsdHist =
      normalized.spendRangeMinUsdHistorical !== undefined
        ? normalized.spendRangeMinUsdHistorical.toFixed(2)
        : null;
    const spendMaxUsdHist =
      normalized.spendRangeMaxUsdHistorical !== undefined
        ? normalized.spendRangeMaxUsdHistorical.toFixed(2)
        : null;

    const ageTargeting = item.demographic_distribution?.map((d) => `${d.age}:${d.percentage}`) ?? null;
    const genderTargeting = item.demographic_distribution?.map((d) => `${d.gender}:${d.percentage}`) ?? null;

    await db
      .insert(rawAds)
      .values({
        id: normalized.id,
        platform: 'meta',
        platformAdId: normalized.platformAdId,
        advertiserId: advertiserDbId,
        bodyText: normalized.bodyText ?? null,
        titleText: normalized.titleText ?? null,
        creativeHash: normalized.creativeHash ?? null,
        adUrl: normalized.adUrl ?? null,
        adType: 'IMAGE',
        impressionsBucket: normalized.impressionsBucket ?? null,
        spendRangeMinArs: spendMinArs,
        spendRangeMaxArs: spendMaxArs,
        spendRangeMinUsd: spendMinUsd,
        spendRangeMaxUsd: spendMaxUsd,
        spendRangeMinUsdHistorical: spendMinUsdHist,
        spendRangeMaxUsdHistorical: spendMaxUsdHist,
        fxRateApplied: normalized.fxRateApplied !== undefined ? normalized.fxRateApplied.toFixed(4) : null,
        firstServed: normalized.firstServed ?? null,
        lastServed: normalized.lastServed ?? null,
        ageTargeting,
        genderTargeting,
        geoTargetingIncluded: normalized.geoTargetingIncluded ?? null,
        rawPayload: normalized.rawPayload ?? null,
      })
      .onConflictDoUpdate({
        target: [rawAds.platform, rawAds.platformAdId],
        set: {
          bodyText: normalized.bodyText ?? null,
          titleText: normalized.titleText ?? null,
          creativeHash: normalized.creativeHash ?? null,
          adUrl: normalized.adUrl ?? null,
          spendRangeMinArs: spendMinArs,
          spendRangeMaxArs: spendMaxArs,
          spendRangeMinUsd: spendMinUsd,
          spendRangeMaxUsd: spendMaxUsd,
          spendRangeMinUsdHistorical: spendMinUsdHist,
          spendRangeMaxUsdHistorical: spendMaxUsdHist,
          fxRateApplied: normalized.fxRateApplied !== undefined ? normalized.fxRateApplied.toFixed(4) : null,
          firstServed: normalized.firstServed ?? null,
          lastServed: normalized.lastServed ?? null,
          updatedAt: new Date(),
        },
      });

    adsSaved++;
  }

  return {
    advertisersSaved,
    adsSaved,
    adsProcessed: collectedAds.size,
  };
}

async function main() {
  const result = await runMetaSampleIngestion();
  console.log('='.repeat(95));
  console.log(`✅ INGESTA DE META FINALIZADA:`);
  console.log(`- Anuncios procesados: ${result.adsProcessed}`);
  console.log(`- Anunciantes guardados/actualizados: ${result.advertisersSaved}`);
  console.log(`- Anuncios raw_ads guardados/actualizados: ${result.adsSaved}`);
  console.log('='.repeat(95));
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error('Error en ingest:meta:sample:', err);
    process.exit(1);
  });
}
