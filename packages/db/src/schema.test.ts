import { describe, it, expect } from 'vitest';
import {
  entities,
  advertisers,
  rawAds,
  rawAdsScalarColumns,
  creativeClassifications,
  clusters,
  clusterMembers,
  dailySnapshots,
  fxRates,
} from './index.js';

describe('Database Schema Definitions', () => {
  it('defines entities table with expected columns', () => {
    expect(entities.id).toBeDefined();
    expect(entities.name).toBeDefined();
    expect(entities.type).toBeDefined();
    expect(entities.aliases).toBeDefined();
  });

  it('defines advertisers table with expected columns', () => {
    expect(advertisers.id).toBeDefined();
    expect(advertisers.platform).toBeDefined();
    expect(advertisers.platformId).toBeDefined();
    expect(advertisers.name).toBeDefined();
    expect(advertisers.byline).toBeDefined();
    expect(advertisers.bylineNormalized).toBeDefined();
    expect(advertisers.entityId).toBeDefined();
    expect(advertisers.isOfficial).toBeDefined();
    expect(advertisers.matchSource).toBeDefined();
    expect(advertisers.inferredType).toBeDefined();
  });

  it('defines raw_ads table with spend, foreign key and historical FX columns', () => {
    expect(rawAds.id).toBeDefined();
    expect(rawAds.advertiserId).toBeDefined();
    expect(rawAds.spendRangeMinArs).toBeDefined();
    expect(rawAds.spendRangeMaxArs).toBeDefined();
    expect(rawAds.spendRangeMinUsdHistorical).toBeDefined();
    expect(rawAds.spendRangeMaxUsdHistorical).toBeDefined();
    expect(rawAds.fxRateApplied).toBeDefined();
  });

  it('defines rawAdsScalarColumns excluding heavy rawPayload to prevent egress leaks', () => {
    expect(rawAdsScalarColumns.id).toBeDefined();
    expect(rawAdsScalarColumns.platform).toBeDefined();
    expect(rawAdsScalarColumns.advertiserId).toBeDefined();
    expect(rawAdsScalarColumns.spendRangeMinUsdHistorical).toBeDefined();
    expect(rawAdsScalarColumns.spendRangeMaxUsdHistorical).toBeDefined();
    expect('rawPayload' in rawAdsScalarColumns).toBe(false);
  });

  it('defines creative_classifications table', () => {
    expect(creativeClassifications.id).toBeDefined();
    expect(creativeClassifications.rawAdId).toBeDefined();
    expect(creativeClassifications.topic).toBeDefined();
    expect(creativeClassifications.tone).toBeDefined();
    expect(creativeClassifications.confidence).toBeDefined();
    expect(creativeClassifications.unlistedTargetsJson).toBeDefined();
  });

  it('defines clusters and cluster_members relations', () => {
    expect(clusters.id).toBeDefined();
    expect(clusters.name).toBeDefined();
    expect(clusters.entityId).toBeDefined();
    expect(clusterMembers.clusterId).toBeDefined();
    expect(clusterMembers.advertiserId).toBeDefined();
  });

  it('defines daily_snapshots table', () => {
    expect(dailySnapshots.snapshotDate).toBeDefined();
    expect(dailySnapshots.totalSpendArs).toBeDefined();
  });

  it('defines fx_rates table for historical exchange rates', () => {
    expect(fxRates.rateDate).toBeDefined();
    expect(fxRates.usdOficial).toBeDefined();
    expect(fxRates.usdMep).toBeDefined();
    expect(fxRates.currency).toBeDefined();
  });
});
