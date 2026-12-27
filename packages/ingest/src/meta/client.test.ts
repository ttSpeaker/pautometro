import { describe, it, expect, vi } from 'vitest';
import { MetaAdsClient, parseMetaUsage, DEFAULT_BROAD_SEARCH_TERMS } from './client.js';
import { createMetaMockFetch, MOCK_ARGENTINA_ADS } from './mocks.js';

describe('Meta Ads Client', () => {
  it('defines the broad search terms in Spanish for general sweep', () => {
    expect(DEFAULT_BROAD_SEARCH_TERMS).toEqual([
      'de',
      'la',
      'argentina',
      'provincia',
    ]);
  });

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
    expect(url.searchParams.get('ad_active_status')).toBe('ALL');
    expect(url.searchParams.get('ad_reached_countries')).toBe('["AR"]');
    expect(url.searchParams.get('search_terms')).toBe('Milei');
    expect(url.searchParams.get('limit')).toBe('25');
  });

  it('never sends search_terms when searchTerms is empty or whitespace', () => {
    const client = new MetaAdsClient({
      accessToken: 'EAAB_TEST_TOKEN',
      apiVersion: 'v21.0',
    });

    const urlEmpty = client.buildUrl({
      searchTerms: '',
      adActiveStatus: 'ALL',
      limit: 250,
    });

    expect(urlEmpty.searchParams.get('ad_active_status')).toBe('ALL');
    expect(urlEmpty.searchParams.has('search_terms')).toBe(false);
    expect(urlEmpty.searchParams.get('limit')).toBe('250');

    const urlWhitespace = client.buildUrl({
      searchTerms: '   ',
      adActiveStatus: 'ALL',
      limit: 250,
    });
    expect(urlWhitespace.searchParams.has('search_terms')).toBe(false);
  });

  it('builds URL with search_page_ids without search_terms and limit 250', () => {
    const client = new MetaAdsClient({
      accessToken: 'EAAB_TEST_TOKEN',
      apiVersion: 'v21.0',
    });

    const url = client.buildUrl({
      searchPageIds: ['12345', '67890'],
      adActiveStatus: 'ALL',
      limit: 250,
    });

    expect(url.searchParams.get('ad_active_status')).toBe('ALL');
    expect(url.searchParams.get('search_page_ids')).toBe('["12345","67890"]');
    expect(url.searchParams.has('search_terms')).toBe(false);
    expect(url.searchParams.get('limit')).toBe('250');
  });

  it('builds URL with delivery date filters, search_page_ids, and limit 500', () => {
    const client = new MetaAdsClient({
      accessToken: 'EAAB_TEST_TOKEN',
      apiVersion: 'v21.0',
    });

    const url = client.buildUrl({
      searchPageIds: ['12345', '67890'],
      adDeliveryDateMin: '2023-01-01',
      adDeliveryDateMax: '2023-12-31',
      limit: 1000, // Should be clamped to 500
    });

    expect(url.searchParams.get('search_page_ids')).toBe('["12345","67890"]');
    expect(url.searchParams.get('ad_delivery_date_min')).toBe('2023-01-01');
    expect(url.searchParams.get('ad_delivery_date_max')).toBe('2023-12-31');
    expect(url.searchParams.get('limit')).toBe('500');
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

  it('never persists the access token embedded in ad_snapshot_url', () => {
    const client = new MetaAdsClient();
    const item = {
      ...MOCK_ARGENTINA_ADS[0]!,
      id: '123456',
      ad_snapshot_url:
        'https://www.facebook.com/ads/archive/render_ad/?id=123456&access_token=EAAB_TEST_TOKEN',
    };

    const ad = client.normalizeAd(item);
    expect(ad.adUrl).toBe('https://www.facebook.com/ads/library/?id=123456');
    expect(ad.rawPayload?.['ad_snapshot_url']).toBe(ad.adUrl);
    expect(JSON.stringify(ad)).not.toMatch(/access_token|EAAB_TEST_TOKEN/);
    expect(item.ad_snapshot_url).toContain('access_token');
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

  it('collects all ads across pages using paging.next URL via fetchPagedAds', async () => {
    const mockFetch = createMetaMockFetch({ pageSize: 1 });
    const client = new MetaAdsClient({
      accessToken: 'TEST_TOKEN',
      fetchFn: mockFetch,
    });

    const allAds = await client.fetchPagedAds({}, 10);
    expect(allAds.length).toBe(3);
    expect(allAds.map((a) => a.id)).toEqual(['meta_ad_101', 'meta_ad_102', 'meta_ad_103']);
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

  const usageHeader = (percent: number, wait: number) => ({
    'x-business-use-case-usage': JSON.stringify({
      '1': [{ type: 'ads_archive', call_count: 3, total_cputime: 1, total_time: percent, estimated_time_to_regain_access: wait }],
    }),
  });

  it('stops asking when Meta announces a long wait', async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ error: { code: 613, message: 'rate limit' } }), { status: 400, headers: usageHeader(112, 995) })
    );
    const client = new MetaAdsClient({ accessToken: 'T', fetchFn, initialBackoffMs: 1 });
    await expect(client.getAdsPage()).rejects.toThrow(/rate limit.*995 minutos/);
    await expect(client.getAdsPage()).rejects.toThrow(/rate limit/);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('keeps the page that reaches the usage cap and stops before the next one', async () => {
    const fetchFn = vi.fn(async () =>
      new Response(JSON.stringify({ data: [{ id: 'x' }], paging: {} }), { status: 200, headers: usageHeader(81, 0) })
    );
    const client = new MetaAdsClient({ accessToken: 'T', fetchFn, maxUsagePercent: 80 });
    expect((await client.getAdsPage()).data).toHaveLength(1);
    await expect(client.getAdsPage()).rejects.toThrow(/81%/);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('ignores a missing or malformed usage header', () => {
    expect(parseMetaUsage(null)).toEqual({ percent: 0, waitMinutes: 0 });
    expect(parseMetaUsage('no es json')).toEqual({ percent: 0, waitMinutes: 0 });
  });

  it('backs off and retries on HTTP 429 status code', async () => {
    let callCount = 0;
    const http429Fetch: typeof fetch = vi.fn().mockImplementation(() => {
      callCount++;
      if (callCount === 1) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: { message: 'Rate limit', code: 17 } }), {
            status: 429,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            data: [{ id: 'ad_after_429', page_id: 'page_1', page_name: 'Test Page' }],
            paging: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });

    const client = new MetaAdsClient({
      accessToken: 'TEST_TOKEN',
      fetchFn: http429Fetch,
      initialBackoffMs: 5,
    });

    const res = await client.getAdsPage();
    expect(callCount).toBe(2);
    expect(res.data[0]?.id).toBe('ad_after_429');
  });

  it('iterateBroadSweep queries broad terms, deduplicates by id, and respects maxAds', async () => {
    const requestedUrls: string[] = [];
    const mockFetch: typeof fetch = vi.fn().mockImplementation((url: string) => {
      requestedUrls.push(url);
      const parsedUrl = new URL(url);
      const term = parsedUrl.searchParams.get('search_terms');

      if (term === 'de') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              data: [
                { id: 'ad_1', page_id: 'p1', page_name: 'P1' },
                { id: 'ad_2', page_id: 'p2', page_name: 'P2' },
              ],
              paging: {},
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      if (term === 'la') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              data: [
                { id: 'ad_2', page_id: 'p2', page_name: 'P2' }, // duplicated
                { id: 'ad_3', page_id: 'p3', page_name: 'P3' },
              ],
              paging: {},
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ data: [], paging: {} }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );
    });

    const client = new MetaAdsClient({
      accessToken: 'TEST_TOKEN',
      fetchFn: mockFetch,
    });

    const items: Array<{ id: string }> = [];
    for await (const ad of client.iterateBroadSweep({
      terms: ['de', 'la'],
      maxAds: 5,
    })) {
      items.push(ad);
    }

    expect(items.map((i) => i.id)).toEqual(['ad_1', 'ad_2', 'ad_3']);
    expect(requestedUrls.length).toBe(2);
    expect(requestedUrls[0]).toContain('search_terms=de');
    expect(requestedUrls[1]).toContain('search_terms=la');
  });

  it('iterateOfficialPages batches up to 10 IDs without search_terms', async () => {
    const requestedBatchParams: string[] = [];
    const mockFetch: typeof fetch = vi.fn().mockImplementation((url: string) => {
      const parsedUrl = new URL(url);
      expect(parsedUrl.searchParams.has('search_terms')).toBe(false);
      expect(parsedUrl.searchParams.get('ad_active_status')).toBe('ALL');
      requestedBatchParams.push(parsedUrl.searchParams.get('search_page_ids') ?? '');

      return Promise.resolve(
        new Response(
          JSON.stringify({
            data: [{ id: `ad_${requestedBatchParams.length}`, page_id: 'p1', page_name: 'P1' }],
            paging: {},
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });

    const client = new MetaAdsClient({
      accessToken: 'TEST_TOKEN',
      fetchFn: mockFetch,
    });

    const pageIds = Array.from({ length: 25 }, (_, i) => `page_${i + 1}`);
    const collected: Array<{ id: string }> = [];

    for await (const ad of client.iterateOfficialPages(pageIds, { batchSize: 10 })) {
      collected.push(ad);
    }

    expect(collected.length).toBe(3);
    expect(requestedBatchParams.length).toBe(3);
    expect(JSON.parse(requestedBatchParams[0]!)).toHaveLength(10);
    expect(JSON.parse(requestedBatchParams[1]!)).toHaveLength(10);
    expect(JSON.parse(requestedBatchParams[2]!)).toHaveLength(5);
  });
});
