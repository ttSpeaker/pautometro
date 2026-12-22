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

import { getDb } from '@gastos/db/client';
import { advertisers, rawAds } from '@gastos/db/schema';
import { sql } from 'drizzle-orm';
import { resolveAdvertiserMatch, loadEntitiesJson } from '@gastos/shared';
import { GoogleBigQueryIngester, createBigQueryClient } from '../google/bigquery-ingester.js';
import {
  parseGoogleAdvertisersFile,
  parseGoogleWeeklySpendFile,
  parseGoogleCreativesFile,
} from '../google/csv-ingester.js';
import { FxService } from '../fx/fx-service.js';
import { ArgentinaDatosProvider } from '../fx/argentina-datos.js';
import { DolarApiProvider } from '../fx/dolar-api.js';
import type { NormalizedAdvertiser, NormalizedAd } from '../types.js';

export interface IngestGoogleOptions {
  creativesLimit?: number;
  rateType?: 'oficial' | 'mep';
}

export async function runGoogleIngestion(options: IngestGoogleOptions = {}): Promise<{
  advertisersCount: number;
  adsCount: number;
  fxCount: number;
}> {
  const rateType = options.rateType ?? 'oficial';
  const creativesLimit = options.creativesLimit ?? (process.env['GOOGLE_INGEST_LIMIT'] ? parseInt(process.env['GOOGLE_INGEST_LIMIT'], 10) : 1000);

  const fxService = new FxService();

  // 1. Sync FX rates from ArgentinaDatos
  try {
    const provider = new ArgentinaDatosProvider();
    const rates = await provider.fetchHistoricalRates('2020-01-01');
    fxService.addRates(rates);
  } catch (err) {
    console.warn('Advertencia al consultar ArgentinaDatos:', err);
  }

  try {
    const dolarApi = new DolarApiProvider();
    const today = await dolarApi.fetchCurrentRates();
    if (today) fxService.addRates([today]);
  } catch {
    // Continue
  }

  const fxCount = await fxService.syncToDatabase();
  console.log(`✅ ${fxCount} tasas de cambio sincronizadas en Neon.`);

  let normalizedAdvertisers: NormalizedAdvertiser[] = [];
  let normalizedAds: NormalizedAd[] = [];

  if (createBigQueryClient()) {
    console.log('📡 Modo BigQuery activo: consultando bigquery-public-data.google_political_ads...');
    const bq = new GoogleBigQueryIngester(undefined, undefined, fxService);

    const [advs, weekly] = await Promise.all([
      bq.fetchAdvertisers('AR'),
      bq.fetchWeeklySpends(),
    ]);

    const historicalUsdByAdvertiser = new Map<string, number>();
    for (const item of weekly) {
      if (!item.spendArs || item.spendArs <= 0) continue;
      const conv = fxService.convertArsToUsd(item.spendArs, item.weekStartDate, rateType, {
        logFallback: true,
        context: item.advertiserName,
      });
      const current = historicalUsdByAdvertiser.get(item.advertiserId) ?? 0;
      historicalUsdByAdvertiser.set(item.advertiserId, current + conv.amountUsd);
    }

    for (const adv of advs) {
      const histUsd = historicalUsdByAdvertiser.get(adv.id);
      if (histUsd !== undefined) {
        adv.spendUsdHistorical = Math.round(histUsd * 100) / 100;
      } else if (adv.spendArs > 0) {
        const fallbackDate = adv.lastSeen ? adv.lastSeen.toISOString().slice(0, 10) : '2023-10-22';
        adv.spendUsdHistorical = fxService.convertArsToUsd(adv.spendArs, fallbackDate, rateType, {
          logFallback: true,
          context: adv.name,
        }).amountUsd;
      } else {
        adv.spendUsdHistorical = 0;
      }
    }

    normalizedAdvertisers = advs;

    console.log(`Consultando creativos de Argentina (límite: ${creativesLimit})...`);
    normalizedAds = await bq.fetchCreatives(undefined, creativesLimit, rateType);
  } else {
    console.log('📁 Modo CSV Bundle activo: procesando archivos locales...');
    const statsPath = path.resolve(process.cwd(), 'google-political-ads-transparency-bundle/google-political-ads-advertiser-stats.csv');
    const weeklyPath = path.resolve(process.cwd(), 'google-political-ads-transparency-bundle/google-political-ads-advertiser-weekly-spend.csv');
    const creativePath = path.resolve(process.cwd(), 'google-political-ads-transparency-bundle/google-political-ads-creative-stats.csv');

    const historicalUsdByAdvertiser = new Map<string, number>();
    if (fs.existsSync(weeklyPath)) {
      const weeklySpends = await parseGoogleWeeklySpendFile(weeklyPath, { fxService, fxRateType: rateType });
      for (const w of weeklySpends) {
        const cur = historicalUsdByAdvertiser.get(w.advertiserId) ?? 0;
        historicalUsdByAdvertiser.set(w.advertiserId, cur + w.spendUsdHistorical);
      }
    }

    if (fs.existsSync(statsPath)) {
      const advs = await parseGoogleAdvertisersFile(statsPath, { regionFilter: 'AR' });
      for (const a of advs) {
        a.spendUsdHistorical = historicalUsdByAdvertiser.get(a.id) ?? fxService.convertArsToUsd(a.spendArs, '2023-10-22', rateType).amountUsd;
      }
      normalizedAdvertisers = advs;
    }

    if (fs.existsSync(creativePath)) {
      normalizedAds = await parseGoogleCreativesFile(creativePath, {
        regionFilter: 'AR',
        limit: creativesLimit,
        fxService,
        fxRateType: rateType,
      });
    }
  }

  // Persist into Neon database idempotently
  const db = getDb();
  const knownAdvertisers = new Set<string>();
  const entities = loadEntitiesJson();

  // Upsert advertisers in batches of 100
  const advBatchSize = 100;
  for (let i = 0; i < normalizedAdvertisers.length; i += advBatchSize) {
    const chunk = normalizedAdvertisers.slice(i, i + advBatchSize);
    for (const adv of chunk) {
      knownAdvertisers.add(adv.id);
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
    }
  }

  // Ensure FK integrity for any missing advertiser referenced by ads
  for (const ad of normalizedAds) {
    if (!knownAdvertisers.has(ad.advertiserId)) {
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
      knownAdvertisers.add(ad.advertiserId);
    }
  }

  // Upsert ads in batches
  const adBatchSize = 100;
  for (let i = 0; i < normalizedAds.length; i += adBatchSize) {
    const chunk = normalizedAds.slice(i, i + adBatchSize);
    for (const ad of chunk) {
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
    }
  }

  return {
    advertisersCount: normalizedAdvertisers.length,
    adsCount: normalizedAds.length,
    fxCount,
  };
}

async function main() {
  console.log('='.repeat(80));
  console.log('🚀 INGESTA COMPLETA/INCREMENTAL - GOOGLE POLITICAL ADS (ARGENTINA)');
  console.log('='.repeat(80));

  const start = Date.now();
  const res = await runGoogleIngestion();
  const elapsed = Date.now() - start;

  console.log(`✅ Ingesta finalizada en ${elapsed} ms.`);
  console.log(`- Tasas FX sincronizadas: ${res.fxCount}`);
  console.log(`- Anunciantes procesados: ${res.advertisersCount}`);
  console.log(`- Anuncios guardados: ${res.adsCount}`);
  console.log('='.repeat(80));
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error('Error en ingesta de Google:', err);
    process.exit(1);
  });
}
