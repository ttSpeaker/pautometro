import { describe, it, expect, vi } from 'vitest';
import { MetaAdsClient } from './client.js';
import { createMetaMockFetch, MOCK_ARGENTINA_ADS } from './mocks.js';

describe('Meta Ads Client', () => {
  it('builds standard Graph API request URL for Argentina political ads', () => {
    const client = new MetaAdsClient({
      accessToken: 'EAAB_TEST_TOKEN',
      apiVersion: 'v21.0',
    });

    const url = client.buildUrl({
      searchTerms: 'Milei',
      limit: 25,
    });

    expect(url.origin).toBe('https://graph.facebook.com');
    expect(url.pathname).toBe('/v21.0/ads_archive');
    expect(url.searchParams.get('access_token')).toBe('EAAB_TEST_TOKEN');
    expect(url.searchParams.get('ad_type')).toBe('POLITICAL_AND_ISSUE_ADS');
    expect(url.searchParams.get('ad_reached_countries')).toBe('["AR"]');
    expect(url.searchParams.get('search_terms')).toBe('Milei');
    expect(url.searchParams.get('limit')).toBe('25');
  });

  it('normalizes Meta ad item into unified NormalizedAd', () => {
    const client = new MetaAdsClient();
    const item = MOCK_ARGENTINA_ADS[0]!;

    const ad = client.normalizeAd(item);
    expect(ad.id).toBe(`meta:${item.id}`);
    expect(ad.platform).toBe('meta');
    expect(ad.platformAdId).toBe(item.id);
    expect(ad.advertiserId).toBe(`meta:${item.page_id}`);
    expect(ad.spendRangeMinArs).toBe(1500000);
    expect(ad.spendRangeMaxArs).toBe(2000000);
    expect(ad.geoTargetingIncluded).toEqual(['Buenos Aires', 'Córdoba', 'Santa Fe']);
  });

  it('iterates through pages using cursor pagination', async () => {
    const mockFetch = createMetaMockFetch({ pageSize: 2 });
    const client = new MetaAdsClient({
      accessToken: 'TEST_TOKEN',
      fetchFn: mockFetch,
    });

    const pages: unknown[][] = [];
    for await (const batch of client.iterateAds({}, 5)) {
      pages.push(batch);
    }

    expect(pages.length).toBe(2);
    expect(pages[0]?.length).toBe(2);
    expect(pages[1]?.length).toBe(1);
  });

  it('backs off and retries on rate limit error 613', async () => {
    // Simulates 1 rate limit failure, then succeeds
    const mockFetch = createMetaMockFetch({
      simulateRateLimitTimes: 1,
      pageSize: 2,
    });

    const client = new MetaAdsClient({
      accessToken: 'TEST_TOKEN',
      fetchFn: mockFetch,
      initialBackoffMs: 10, // Short backoff for test speed
    });

    const response = await client.getAdsPage();
    expect(response.data).toBeDefined();
    expect(response.data.length).toBeGreaterThan(0);
  });

  it('throws error when rate limit persists beyond maxRetries', async () => {
    // Always rate limited with a fresh Response instance per call
    const persistentRateLimitFetch: typeof fetch = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            error: {
              message: 'Calls to this api have exceeded the rate limit',
              type: 'OAuthException',
              code: 613,
            },
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        )
      )
    );

    const client = new MetaAdsClient({
      accessToken: 'TEST_TOKEN',
      fetchFn: persistentRateLimitFetch,
      maxRetries: 2,
      initialBackoffMs: 5,
    });

    await expect(client.getAdsPage()).rejects.toThrow('Meta API request failed after 2 retries');
  });
});
