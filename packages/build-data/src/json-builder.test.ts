import { describe, it, expect } from 'vitest';
import { getTransparencyUrl, getAdSnapshotUrl } from './json-builder.js';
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
});
