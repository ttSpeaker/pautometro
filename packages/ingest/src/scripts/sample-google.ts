import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';

// Load .env from cwd or repo root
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

import { sql } from 'drizzle-orm';
import { getDb } from '@gastos/db/client';
import { advertisers, rawAds } from '@gastos/db/schema';
import { resolveAdvertiserMatch, loadEntitiesJson } from '@gastos/shared';
import {
  parseGoogleAdvertisersFile,
  parseGoogleWeeklySpendFile,
} from '../google/csv-ingester.js';
import { GoogleBigQueryIngester, createBigQueryClient } from '../google/bigquery-ingester.js';
import { FxService } from '../fx/fx-service.js';
import { DolarApiProvider } from '../fx/dolar-api.js';
import { ArgentinaDatosProvider } from '../fx/argentina-datos.js';
import type { FxRateType } from '../fx/types.js';
import type { NormalizedAdvertiser, NormalizedAd } from '../types.js';

export interface TopAdvertisersOptions {
  limit?: number;
  rateType?: FxRateType;
  useBigQueryIfAvailable?: boolean;
  fxService?: FxService;
}

export async function getTopGoogleArgentinaAdvertisers(
  options: TopAdvertisersOptions = {}
): Promise<NormalizedAdvertiser[]> {
  const limit = options.limit ?? 10;
  const rateType = options.rateType ?? 'mep';
  const fxService = options.fxService ?? new FxService();

  // Try BigQuery if configured and requested
  if (options.useBigQueryIfAvailable !== false && createBigQueryClient()) {
    try {
      const bqIngester = new GoogleBigQueryIngester(undefined, undefined, fxService);
      const [bqAdvertisers, weeklySpends] = await Promise.all([
        bqIngester.fetchAdvertisers('AR'),
        bqIngester.fetchWeeklySpends(),
      ]);

      const historicalUsdByAdvertiser = new Map<string, number>();
      for (const item of weeklySpends) {
        if (!item.spendArs || item.spendArs <= 0) continue;
        const conv = fxService.convertArsToUsd(item.spendArs, item.weekStartDate, rateType, {
          logFallback: true,
          context: item.advertiserName,
        });
        const current = historicalUsdByAdvertiser.get(item.advertiserId) ?? 0;
        historicalUsdByAdvertiser.set(item.advertiserId, current + conv.amountUsd);
      }

      for (const adv of bqAdvertisers) {
        const historicalUsd = historicalUsdByAdvertiser.get(adv.id);
        if (historicalUsd !== undefined) {
          adv.spendUsdHistorical = Math.round(historicalUsd * 100) / 100;
        } else if (adv.spendArs > 0) {
          const fallbackDate = adv.lastSeen ? adv.lastSeen.toISOString().slice(0, 10) : '2023-10-22';
          console.warn(
            `[FX Warning] Anunciante ${adv.name} sin desglose en weekly_spend. Usando fecha ${fallbackDate}.`
          );
          adv.spendUsdHistorical = fxService.convertArsToUsd(adv.spendArs, fallbackDate, rateType, {
            logFallback: true,
            context: adv.name,
          }).amountUsd;
        } else {
          adv.spendUsdHistorical = 0;
        }
      }

      const sorted = bqAdvertisers.sort(
        (a, b) => (b.spendUsdHistorical ?? 0) - (a.spendUsdHistorical ?? 0)
      );
      return sorted.slice(0, limit);
    } catch (err) {
      console.warn('BigQuery weekly spend query failed, falling back to CSV bundle:', err);
    }
  }

  const candidateStatsPaths = [
    path.resolve(process.cwd(), 'google-political-ads-transparency-bundle/google-political-ads-advertiser-stats.csv'),
    path.resolve(process.cwd(), '../../google-political-ads-transparency-bundle/google-political-ads-advertiser-stats.csv'),
    path.resolve(process.cwd(), '../google-political-ads-transparency-bundle/google-political-ads-advertiser-stats.csv'),
  ];

  const candidateWeeklyPaths = [
    path.resolve(process.cwd(), 'google-political-ads-transparency-bundle/google-political-ads-advertiser-weekly-spend.csv'),
    path.resolve(process.cwd(), '../../google-political-ads-transparency-bundle/google-political-ads-advertiser-weekly-spend.csv'),
    path.resolve(process.cwd(), '../google-political-ads-transparency-bundle/google-political-ads-advertiser-weekly-spend.csv'),
  ];

  const statsPath = candidateStatsPaths.find((p) => fs.existsSync(p));
  if (!statsPath) {
    throw new Error('Dataset file google-political-ads-advertiser-stats.csv not found');
  }

  const weeklyPath = candidateWeeklyPaths.find((p) => fs.existsSync(p));

  const historicalUsdByAdvertiser = new Map<string, number>();
  if (weeklyPath) {
    const weeklySpends = await parseGoogleWeeklySpendFile(weeklyPath, {
      fxService,
      fxRateType: rateType,
    });
    for (const item of weeklySpends) {
      const current = historicalUsdByAdvertiser.get(item.advertiserId) ?? 0;
      historicalUsdByAdvertiser.set(item.advertiserId, current + item.spendUsdHistorical);
    }
  }

  const advertisersList = await parseGoogleAdvertisersFile(statsPath, {
    regionFilter: 'AR',
  });

  for (const adv of advertisersList) {
    const historicalUsd = historicalUsdByAdvertiser.get(adv.id);
    if (historicalUsd !== undefined) {
      adv.spendUsdHistorical = Math.round(historicalUsd * 100) / 100;
    } else {
      adv.spendUsdHistorical = fxService.convertArsToUsd(adv.spendArs, '2023-10-22', rateType).amountUsd;
    }
  }

  const sorted = advertisersList.sort(
    (a, b) => (b.spendUsdHistorical ?? 0) - (a.spendUsdHistorical ?? 0)
  );
  return sorted.slice(0, limit);
}

export async function fetchArgentinaCreativesSample(
  limit = 50,
  fxService?: FxService,
  advertiserIds?: string[]
): Promise<NormalizedAd[]> {
  const service = fxService ?? new FxService();
  if (createBigQueryClient()) {
    try {
      const bq = new GoogleBigQueryIngester(undefined, undefined, service);
      return await bq.fetchCreatives(advertiserIds, limit, 'oficial');
    } catch (err) {
      console.error('fetchArgentinaCreativesSample error:', err);
    }
  }
  return [];
}

export async function persistAdvertisersAndAds(
  advertisersList: NormalizedAdvertiser[],
  creativesList: NormalizedAd[]
): Promise<{ advertisersSaved: number; adsSaved: number }> {
  const db = getDb();
  let advertisersSaved = 0;
  let adsSaved = 0;

  const knownAdvertiserIds = new Set<string>();
  const entities = loadEntitiesJson();

  for (const adv of advertisersList) {
    knownAdvertiserIds.add(adv.id);
    const match = resolveAdvertiserMatch(
      {
        platform: adv.platform,
        platformId: adv.platformId,
        name: adv.name,
        byline: null,
      },
      entities
    );

    await db
      .insert(advertisers)
      .values({
        id: adv.id,
        platform: adv.platform,
        platformId: adv.platformId,
        name: adv.name,
        entityId: match.entityId,
        isOfficial: match.isOfficial,
        matchSource: match.matchSource,
        inferredType: match.inferredType,
        publicIdsList: adv.publicIdsList,
        regions: adv.regions,
        elections: adv.elections,
        totalCreatives: adv.totalCreatives,
        spendArs: adv.spendArs.toFixed(2),
        spendUsd: (adv.spendUsdHistorical ?? adv.spendUsd).toFixed(2),
        firstSeen: adv.firstSeen,
        lastSeen: adv.lastSeen,
      })
      .onConflictDoUpdate({
        target: [advertisers.platform, advertisers.platformId],
        set: {
          name: adv.name,
          totalCreatives: adv.totalCreatives,
          spendArs: adv.spendArs.toFixed(2),
          spendUsd: (adv.spendUsdHistorical ?? adv.spendUsd).toFixed(2),
          entityId: sql`CASE WHEN ${advertisers.matchSource} = 'verified' THEN ${advertisers.entityId} ELSE ${match.entityId} END`,
          isOfficial: sql`CASE WHEN ${advertisers.matchSource} = 'verified' THEN ${advertisers.isOfficial} ELSE ${match.isOfficial} END`,
          matchSource: sql`CASE WHEN ${advertisers.matchSource} = 'verified' THEN ${advertisers.matchSource} ELSE ${match.matchSource} END`,
          inferredType: sql`CASE WHEN ${advertisers.matchSource} = 'verified' THEN ${advertisers.inferredType} ELSE ${match.inferredType} END`,
          updatedAt: new Date(),
        },
      });
    advertisersSaved++;
  }

  for (const ad of creativesList) {
    if (!knownAdvertiserIds.has(ad.advertiserId)) {
      const platformId = ad.advertiserId.replace(/^google:/, '');
      const rawName = (ad.rawPayload as { Advertiser_Name?: string })?.Advertiser_Name || 'Anunciante Google';
      const match = resolveAdvertiserMatch(
        {
          platform: 'google',
          platformId,
          name: rawName,
          byline: null,
        },
        entities
      );

      await db
        .insert(advertisers)
        .values({
          id: ad.advertiserId,
          platform: 'google',
          platformId,
          name: rawName,
          entityId: match.entityId,
          isOfficial: match.isOfficial,
          matchSource: match.matchSource,
          inferredType: match.inferredType,
          regions: ['AR'],
          totalCreatives: 1,
          spendArs: '0.00',
          spendUsd: '0.00',
        })
        .onConflictDoUpdate({
          target: [advertisers.platform, advertisers.platformId],
          set: {
            name: rawName,
            entityId: sql`CASE WHEN ${advertisers.matchSource} = 'verified' THEN ${advertisers.entityId} ELSE ${match.entityId} END`,
            isOfficial: sql`CASE WHEN ${advertisers.matchSource} = 'verified' THEN ${advertisers.isOfficial} ELSE ${match.isOfficial} END`,
            matchSource: sql`CASE WHEN ${advertisers.matchSource} = 'verified' THEN ${advertisers.matchSource} ELSE ${match.matchSource} END`,
            inferredType: sql`CASE WHEN ${advertisers.matchSource} = 'verified' THEN ${advertisers.inferredType} ELSE ${match.inferredType} END`,
            updatedAt: new Date(),
          },
        });
      knownAdvertiserIds.add(ad.advertiserId);
      advertisersSaved++;
    }
  }

  for (const ad of creativesList) {
    await db
      .insert(rawAds)
      .values({
        id: ad.id,
        platform: ad.platform,
        platformAdId: ad.platformAdId,
        advertiserId: ad.advertiserId,
        adUrl: ad.adUrl,
        adType: ad.adType,
        impressionsBucket: ad.impressionsBucket,
        spendRangeMinArs: ad.spendRangeMinArs !== undefined ? ad.spendRangeMinArs.toFixed(2) : null,
        spendRangeMaxArs: ad.spendRangeMaxArs !== undefined ? ad.spendRangeMaxArs.toFixed(2) : null,
        spendRangeMinUsd: ad.spendRangeMinUsd !== undefined ? ad.spendRangeMinUsd.toFixed(2) : null,
        spendRangeMaxUsd: ad.spendRangeMaxUsd !== undefined ? ad.spendRangeMaxUsd.toFixed(2) : null,
        spendRangeMinUsdHistorical:
          ad.spendRangeMinUsdHistorical !== undefined
            ? ad.spendRangeMinUsdHistorical.toFixed(2)
            : null,
        spendRangeMaxUsdHistorical:
          ad.spendRangeMaxUsdHistorical !== undefined
            ? ad.spendRangeMaxUsdHistorical.toFixed(2)
            : null,
        fxRateApplied: ad.fxRateApplied !== undefined ? ad.fxRateApplied.toFixed(4) : null,
        firstServed: ad.firstServed,
        lastServed: ad.lastServed,
        numOfDays: ad.numOfDays,
        ageTargeting: ad.ageTargeting,
        genderTargeting: ad.genderTargeting,
        geoTargetingIncluded: ad.geoTargetingIncluded,
        geoTargetingExcluded: ad.geoTargetingExcluded,
        isFundedByGrants: ad.isFundedByGrants ?? false,
        rawPayload: ad.rawPayload,
      })
      .onConflictDoUpdate({
        target: [rawAds.platform, rawAds.platformAdId],
        set: {
          spendRangeMinArs: ad.spendRangeMinArs !== undefined ? ad.spendRangeMinArs.toFixed(2) : null,
          spendRangeMaxArs: ad.spendRangeMaxArs !== undefined ? ad.spendRangeMaxArs.toFixed(2) : null,
          spendRangeMinUsdHistorical:
            ad.spendRangeMinUsdHistorical !== undefined
              ? ad.spendRangeMinUsdHistorical.toFixed(2)
              : null,
          spendRangeMaxUsdHistorical:
            ad.spendRangeMaxUsdHistorical !== undefined
              ? ad.spendRangeMaxUsdHistorical.toFixed(2)
              : null,
          fxRateApplied: ad.fxRateApplied !== undefined ? ad.fxRateApplied.toFixed(4) : null,
          firstServed: ad.firstServed,
          lastServed: ad.lastServed,
          updatedAt: new Date(),
        },
      });
    adsSaved++;
  }

  return { advertisersSaved, adsSaved };
}

export function formatCurrencyARS(amount: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatCurrencyUSD(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

async function main() {
  console.log('='.repeat(95));
  console.log('📊 GOOGLE POLITICAL ADS - TOP 10 ANUNCIANTES EN ARGENTINA (DESINFLACIONADO EN USD HISTÓRICO)');
  console.log('='.repeat(95));

  const startTime = Date.now();
  const fxService = new FxService();

  // 1. Sync full historical FX series from ArgentinaDatos into Neon
  try {
    const argentinaDatos = new ArgentinaDatosProvider();
    const fetchedRates = await argentinaDatos.fetchHistoricalRates('2020-01-01');
    fxService.addRates(fetchedRates);
    console.log(`Cotizaciones descargadas de ArgentinaDatos: ${fetchedRates.length} días (2020 a hoy).`);
  } catch (err) {
    console.warn('Advertencia al consultar ArgentinaDatos en vivo:', err);
  }

  try {
    const dolarApi = new DolarApiProvider();
    const todayRate = await dolarApi.fetchCurrentRates();
    if (todayRate) {
      fxService.addRates([todayRate]);
    }
  } catch {
    // Continue
  }

  const fxCount = await fxService.syncToDatabase();
  console.log(`✅ ${fxCount} tasas de cambio históricas (ARS/USD Oficial y MEP) sincronizadas en Neon.`);

  // 2. Query top advertisers with exact weekly spend historical FX conversion (MEP)
  const top10 = await getTopGoogleArgentinaAdvertisers({ limit: 10, rateType: 'mep', fxService });

  // 3. Fetch creatives for top advertisers
  const topPlatformIds = top10.map((a) => a.platformId);
  const creatives = await fetchArgentinaCreativesSample(50, fxService, topPlatformIds);

  // 4. Persist strictly AR advertisers and raw ads with ON CONFLICT DO UPDATE (idempotent)
  const { advertisersSaved, adsSaved } = await persistAdvertisersAndAds(top10, creatives);
  console.log(`✅ ${advertisersSaved} anunciantes y ${adsSaved} anuncios de Argentina (AR) sincronizados en Neon.`);

  const elapsed = Date.now() - startTime;

  const tableData = top10.map((adv, index) => ({
    Rank: `#${index + 1}`,
    Anunciante: adv.name.length > 34 ? `${adv.name.slice(0, 31)}...` : adv.name,
    'USD Histórico (MEP)': formatCurrencyUSD(adv.spendUsdHistorical ?? 0),
    'Gasto ARS Nominal': formatCurrencyARS(adv.spendArs),
    Creativos: adv.totalCreatives,
    ID: adv.platformId,
  }));

  console.table(tableData);
  console.log(`Conversión FX histórica calculada semana a semana con cotización USD MEP (evita distorsión de brecha cambiaria).`);
  console.log(`Procesado en ${elapsed} ms.`);
  console.log('='.repeat(95));

  // 5. Query and display raw_ads composition and text availability in Neon
  const db = getDb();
  const [adTypes, textStats] = await Promise.all([
    db.execute(
      sql.raw(`
        SELECT ad_type, count(*)::int AS count
        FROM raw_ads
        GROUP BY ad_type
        ORDER BY count DESC
      `)
    ),
    db.execute(
      sql.raw(`
        SELECT
          count(*)::int AS total,
          count(CASE WHEN length(coalesce(body_text, '') || coalesce(title_text, '')) >= 20 THEN 1 END)::int AS with_analyzable_text,
          count(CASE WHEN length(coalesce(body_text, '') || coalesce(title_text, '')) < 20 THEN 1 END)::int AS without_analyzable_text
        FROM raw_ads
      `)
    ),
  ]);

  console.log('📋 DESGLOSE DE FORMATOS Y TEXTO EN raw_ads (Neon):');
  console.log('Formatos:', adTypes);
  console.log('Disponibilidad de texto:', textStats);
  console.log('='.repeat(95));

  process.exit(0);
}

// Run directly when called from CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error('Error executing sample script:', message);
    process.exit(1);
  });
}
