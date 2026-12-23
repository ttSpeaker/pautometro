import { pgTable, text, integer, numeric, timestamp, jsonb, boolean, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { advertisers } from './advertisers.js';

export const rawAds = pgTable(
  'raw_ads',
  {
    id: text('id').primaryKey(),
    platform: text('platform').notNull(), // 'google' | 'meta'
    platformAdId: text('platform_ad_id').notNull(),
    advertiserId: text('advertiser_id')
      .references(() => advertisers.id, { onDelete: 'cascade' })
      .notNull(),
    bodyText: text('body_text'),
    titleText: text('title_text'),
    creativeHash: text('creative_hash'),
    adUrl: text('ad_url'),
    adType: text('ad_type'), // 'TEXT' | 'IMAGE' | 'VIDEO'
    impressionsBucket: text('impressions_bucket'),
    spendRangeMinArs: numeric('spend_range_min_ars', { precision: 18, scale: 2 }),
    spendRangeMaxArs: numeric('spend_range_max_ars', { precision: 18, scale: 2 }),
    spendRangeMinUsd: numeric('spend_range_min_usd', { precision: 18, scale: 2 }),
    spendRangeMaxUsd: numeric('spend_range_max_usd', { precision: 18, scale: 2 }),
    spendRangeMinUsdHistorical: numeric('spend_range_min_usd_historical', { precision: 18, scale: 2 }),
    spendRangeMaxUsdHistorical: numeric('spend_range_max_usd_historical', { precision: 18, scale: 2 }),
    fxRateApplied: numeric('fx_rate_applied', { precision: 12, scale: 4 }),
    firstServed: timestamp('first_served', { withTimezone: true }),
    lastServed: timestamp('last_served', { withTimezone: true }),
    numOfDays: integer('num_of_days'),
    ageTargeting: jsonb('age_targeting').$type<string[]>(),
    genderTargeting: jsonb('gender_targeting').$type<string[]>(),
    geoTargetingIncluded: jsonb('geo_targeting_included').$type<string[]>(),
    geoTargetingExcluded: jsonb('geo_targeting_excluded').$type<string[]>(),
    isFundedByGrants: boolean('is_funded_by_grants').default(false).notNull(),
    rawPayload: jsonb('raw_payload').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('raw_ads_platform_platform_ad_id_unique_idx').on(table.platform, table.platformAdId),
    index('raw_ads_advertiser_id_idx').on(table.advertiserId),
    index('raw_ads_creative_hash_idx').on(table.creativeHash),
    index('raw_ads_first_served_idx').on(table.firstServed),
  ]
);

export type RawAd = typeof rawAds.$inferSelect;
export type NewRawAd = typeof rawAds.$inferInsert;

/**
 * Proyección de columnas escalares de raw_ads que EXCLUYE explícitamente `rawPayload`.
 * Usar siempre en selects para evitar transferencias de red pesadas desde Neon.
 */
export const rawAdsScalarColumns = {
  id: rawAds.id,
  platform: rawAds.platform,
  platformAdId: rawAds.platformAdId,
  advertiserId: rawAds.advertiserId,
  bodyText: rawAds.bodyText,
  titleText: rawAds.titleText,
  creativeHash: rawAds.creativeHash,
  adUrl: rawAds.adUrl,
  adType: rawAds.adType,
  impressionsBucket: rawAds.impressionsBucket,
  spendRangeMinArs: rawAds.spendRangeMinArs,
  spendRangeMaxArs: rawAds.spendRangeMaxArs,
  spendRangeMinUsd: rawAds.spendRangeMinUsd,
  spendRangeMaxUsd: rawAds.spendRangeMaxUsd,
  spendRangeMinUsdHistorical: rawAds.spendRangeMinUsdHistorical,
  spendRangeMaxUsdHistorical: rawAds.spendRangeMaxUsdHistorical,
  fxRateApplied: rawAds.fxRateApplied,
  firstServed: rawAds.firstServed,
  lastServed: rawAds.lastServed,
  numOfDays: rawAds.numOfDays,
  ageTargeting: rawAds.ageTargeting,
  genderTargeting: rawAds.genderTargeting,
  geoTargetingIncluded: rawAds.geoTargetingIncluded,
  geoTargetingExcluded: rawAds.geoTargetingExcluded,
  isFundedByGrants: rawAds.isFundedByGrants,
  createdAt: rawAds.createdAt,
  updatedAt: rawAds.updatedAt,
};

export type RawAdScalar = {
  [K in keyof typeof rawAdsScalarColumns]: (typeof rawAdsScalarColumns)[K]['_']['data'];
};

