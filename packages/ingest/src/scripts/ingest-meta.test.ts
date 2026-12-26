import { describe, it, expect, vi } from 'vitest';
import { MetaAdsClient, DEFAULT_BROAD_SEARCH_TERMS } from '../meta/client.js';
import type { MetaAdsSearchParams, MetaAdItem } from '../meta/types.js';
import { forEachAdsPage } from './ingest-meta.js';

describe('Meta Ingestion Script Logic', () => {
  it('ensures broad search terms list matches required Spanish stopwords and terms', () => {
    expect(DEFAULT_BROAD_SEARCH_TERMS).toEqual([
      'de',
      'la',
      'argentina',
      'provincia',
    ]);
  });

  it('generates queries with search_terms non-empty for broad terms sweep', () => {
    const client = new MetaAdsClient({ accessToken: 'TEST' });

    for (const term of DEFAULT_BROAD_SEARCH_TERMS) {
      const url = client.buildUrl({
        searchTerms: term,
        adReachedCountries: ['AR'],
        adType: 'POLITICAL_AND_ISSUE_ADS',
        adActiveStatus: 'ALL',
        limit: 250,
      });

      expect(url.searchParams.get('search_terms')).toBe(term);
      expect(url.searchParams.get('ad_active_status')).toBe('ALL');
      expect(url.searchParams.get('limit')).toBe('250');
      expect(url.searchParams.has('search_page_ids')).toBe(false);
    }
  });

  it('generates official page queries in batches of up to 10 IDs without search_terms', () => {
    const client = new MetaAdsClient({ accessToken: 'TEST' });
    const batch = ['page_1', 'page_2', 'page_3'];

    const url = client.buildUrl({
      searchPageIds: batch,
      adReachedCountries: ['AR'],
      adType: 'POLITICAL_AND_ISSUE_ADS',
      adActiveStatus: 'ALL',
      limit: 250,
    });

    expect(url.searchParams.get('search_page_ids')).toBe(JSON.stringify(batch));
    expect(url.searchParams.has('search_terms')).toBe(false);
    expect(url.searchParams.get('ad_active_status')).toBe('ALL');
  });

  it('deduplicates ads by id across multiple broad terms', async () => {
    const queriesCalled: MetaAdsSearchParams[] = [];

    const mockAdsTermDe: MetaAdItem[] = [
      { id: 'meta_1', page_id: 'p1', page_name: 'Page 1', currency: 'ARS' },
      { id: 'meta_2', page_id: 'p2', page_name: 'Page 2', currency: 'ARS' },
    ];

    const mockAdsTermLa: MetaAdItem[] = [
      { id: 'meta_2', page_id: 'p2', page_name: 'Page 2', currency: 'ARS' }, // duplicado
      { id: 'meta_3', page_id: 'p3', page_name: 'Page 3', currency: 'ARS' },
    ];

    const mockClient = {
      iterateAds: vi.fn().mockImplementation(async function* (params: MetaAdsSearchParams) {
        queriesCalled.push(params);
        if (params.searchTerms === 'de') {
          yield mockAdsTermDe;
        } else if (params.searchTerms === 'la') {
          yield mockAdsTermLa;
        } else {
          yield [];
        }
      }),
    };

    const collected = new Map<string, MetaAdItem>();
    const broadTerms = ['de', 'la'];

    for (const term of broadTerms) {
      for await (const pageItems of mockClient.iterateAds({
        searchTerms: term,
        adReachedCountries: ['AR'],
        adType: 'POLITICAL_AND_ISSUE_ADS',
        adActiveStatus: 'ALL',
        limit: 250,
      })) {
        for (const item of pageItems) {
          collected.set(item.id, item);
        }
      }
    }

    expect(collected.size).toBe(3);
    expect(Array.from(collected.keys())).toEqual(['meta_1', 'meta_2', 'meta_3']);
    expect(queriesCalled.length).toBe(2);
    expect(queriesCalled[0]?.searchTerms).toBe('de');
    expect(queriesCalled[1]?.searchTerms).toBe('la');
  });

  it('isolates a missing page without losing the ads of the rest of the batch', async () => {
    const calls: string[][] = [];
    const client = {
      async *iterateAds(params: MetaAdsSearchParams = {}) {
        const ids = params.searchPageIds ?? [];
        calls.push(ids);
        if (ids.includes('borrada')) throw new Error('Meta Graph API Error [33]: This object does not exist');
        yield ids.map((id) => ({ id: `ad-${id}`, page_id: id, page_name: id }) as MetaAdItem);
      },
    };
    const seen: string[] = [];
    const failed = await forEachAdsPage(client, ['a', 'b', 'borrada', 'c'], {}, 10, async (items) => {
      seen.push(...items.map((x) => x.page_id));
    });
    expect(failed).toEqual([{ id: 'borrada', missing: true }]);
    expect(seen).toEqual(['a', 'b', 'c']);
    expect(calls).toHaveLength(5);
  });

  it('does not multiply requests when Meta is limiting them', async () => {
    let calls = 0;
    const client = {
      // eslint-disable-next-line require-yield
      async *iterateAds(): AsyncGenerator<MetaAdItem[], void, unknown> {
        calls++;
        throw new Error('Meta API request failed after 3 retries due to rate limit.');
      },
    };
    expect(await forEachAdsPage(client, ['a', 'b'], {}, 10, async () => {})).toEqual([
      { id: 'a', missing: false },
      { id: 'b', missing: false },
    ]);
    expect(calls).toBe(1);
  });
});
