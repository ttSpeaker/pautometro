import { sql } from 'drizzle-orm';
import { rawAds, advertisers, type NewRawAd, type NewAdvertiser } from '@gastos/db/schema';
import type { Database } from '@gastos/db/client';
import type { NormalizedAd, NormalizedAdvertiser } from './types.js';

export interface UpsertRawAdsOptions {
  chunkSize?: number | undefined;
  skipExisting?: boolean | undefined;
}

export function buildRawAdInsertPayload(ad: NormalizedAd): NewRawAd {
  return {
    id: ad.id,
    platform: ad.platform,
    platformAdId: ad.platformAdId,
    advertiserId: ad.advertiserId,
    bodyText: ad.bodyText ?? null,
    titleText: ad.titleText ?? null,
    creativeHash: ad.creativeHash ?? null,
    adUrl: ad.adUrl ?? null,
    adType: ad.adType ?? 'IMAGE',
    impressionsBucket: ad.impressionsBucket ?? null,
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
    firstServed: ad.firstServed ?? null,
    lastServed: ad.lastServed ?? null,
    numOfDays: ad.numOfDays ?? null,
    ageTargeting: ad.ageTargeting ?? null,
    genderTargeting: ad.genderTargeting ?? null,
    geoTargetingIncluded: ad.geoTargetingIncluded ?? null,
    geoTargetingExcluded: ad.geoTargetingExcluded ?? null,
    isFundedByGrants: ad.isFundedByGrants ?? false,
    rawPayload: ad.rawPayload ?? null,
  };
}

export async function upsertRawAdsInChunks(
  db: Database,
  ads: NormalizedAd[],
  options: UpsertRawAdsOptions = {}
): Promise<number> {
  const chunkSize = options.chunkSize ?? 500;
  const skipExisting = options.skipExisting ?? false;
  let totalUpserted = 0;

  for (let i = 0; i < ads.length; i += chunkSize) {
    const chunk = ads.slice(i, i + chunkSize);
    if (chunk.length === 0) continue;

    const values = chunk.map(buildRawAdInsertPayload);

    if (skipExisting) {
      await db
        .insert(rawAds)
        .values(values)
        .onConflictDoNothing({
          target: [rawAds.platform, rawAds.platformAdId],
        });
    } else {
      await db
        .insert(rawAds)
        .values(values)
        .onConflictDoUpdate({
          target: [rawAds.platform, rawAds.platformAdId],
          set: {
            bodyText: sql`excluded.body_text`,
            titleText: sql`excluded.title_text`,
            creativeHash: sql`excluded.creative_hash`,
            adUrl: sql`excluded.ad_url`,
            spendRangeMinArs: sql`excluded.spend_range_min_ars`,
            spendRangeMaxArs: sql`excluded.spend_range_max_ars`,
            spendRangeMinUsd: sql`excluded.spend_range_min_usd`,
            spendRangeMaxUsd: sql`excluded.spend_range_max_usd`,
            spendRangeMinUsdHistorical: sql`excluded.spend_range_min_usd_historical`,
            spendRangeMaxUsdHistorical: sql`excluded.spend_range_max_usd_historical`,
            fxRateApplied: sql`excluded.fx_rate_applied`,
            firstServed: sql`excluded.first_served`,
            lastServed: sql`excluded.last_served`,
            numOfDays: sql`excluded.num_of_days`,
            ageTargeting: sql`excluded.age_targeting`,
            genderTargeting: sql`excluded.gender_targeting`,
            geoTargetingIncluded: sql`excluded.geo_targeting_included`,
            geoTargetingExcluded: sql`excluded.geo_targeting_excluded`,
            isFundedByGrants: sql`excluded.is_funded_by_grants`,
            rawPayload: sql`excluded.raw_payload`,
            updatedAt: new Date(),
          },
        });
    }

    totalUpserted += chunk.length;
  }

  return totalUpserted;
}

export async function upsertAdvertisersInChunks(
  db: Database,
  advs: Array<
    NormalizedAdvertiser & {
      bylineNormalized?: string | null | undefined;
      entityId?: string | null | undefined;
      isOfficial?: boolean | undefined;
      matchSource?: 'verified' | 'rule' | null | undefined;
      inferredType?: 'state_org' | 'party' | 'media' | 'agency' | null | undefined;
    }
  >,
  options: { chunkSize?: number | undefined; keepExisting?: boolean | undefined } = {}
): Promise<number> {
  const chunkSize = options.chunkSize ?? 500;
  let totalUpserted = 0;

  for (let i = 0; i < advs.length; i += chunkSize) {
    const chunk = advs.slice(i, i + chunkSize);
    if (chunk.length === 0) continue;

    const values: NewAdvertiser[] = chunk.map((a) => ({
      id: a.id,
      platform: a.platform,
      platformId: a.platformId,
      name: a.name,
      byline: a.byline ?? null,
      bylineNormalized: a.bylineNormalized ?? null,
      entityId: a.entityId ?? null,
      isOfficial: a.isOfficial ?? false,
      matchSource: a.matchSource ?? null,
      inferredType: a.inferredType ?? null,
      publicIdsList: a.publicIdsList ?? null,
      regions: a.regions ?? null,
      elections: a.elections ?? null,
      totalCreatives: a.totalCreatives ?? 0,
      spendArs: (a.spendArs ?? 0).toFixed(2),
      spendUsd: (a.spendUsd ?? 0).toFixed(2),
      extraSpend: a.extraSpend ?? null,
      firstSeen: a.firstSeen ?? null,
      lastSeen: a.lastSeen ?? null,
    }));

    if (options.keepExisting) {
      await db.insert(advertisers).values(values).onConflictDoNothing({
        target: [advertisers.platform, advertisers.platformId],
      });
      totalUpserted += chunk.length;
      continue;
    }

    await db
      .insert(advertisers)
      .values(values)
      .onConflictDoUpdate({
        target: [advertisers.platform, advertisers.platformId],
        set: {
          name: sql`excluded.name`,
          byline: sql`excluded.byline`,
          bylineNormalized: sql`excluded.byline_normalized`,
          entityId: sql`CASE WHEN ${advertisers.matchSource} = 'verified' THEN ${advertisers.entityId} ELSE excluded.entity_id END`,
          isOfficial: sql`CASE WHEN ${advertisers.matchSource} = 'verified' THEN ${advertisers.isOfficial} ELSE excluded.is_official END`,
          matchSource: sql`CASE WHEN ${advertisers.matchSource} = 'verified' THEN ${advertisers.matchSource} ELSE excluded.match_source END`,
          inferredType: sql`CASE WHEN ${advertisers.matchSource} = 'verified' THEN ${advertisers.inferredType} ELSE excluded.inferred_type END`,
          regions: sql`excluded.regions`,
          totalCreatives: sql`excluded.total_creatives`,
          spendArs: sql`excluded.spend_ars`,
          spendUsd: sql`excluded.spend_usd`,
          updatedAt: new Date(),
        },
      });

    totalUpserted += chunk.length;
  }

  return totalUpserted;
}
