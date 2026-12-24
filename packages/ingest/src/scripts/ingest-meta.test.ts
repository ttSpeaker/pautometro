import { describe, it, expect, vi } from 'vitest';
import { MetaAdsClient, DEFAULT_BROAD_SEARCH_TERMS } from '../meta/client.js';
import type { MetaAdsSearchParams, MetaAdItem } from '../meta/types.js';
import { calculateOfficialPagesLimit } from './ingest-meta.js';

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

  describe('calculateOfficialPagesLimit', () => {
    it('returns 50% floored of total limit when onlyOfficial is false', () => {
      expect(calculateOfficialPagesLimit(2500, false)).toBe(1250);
      expect(calculateOfficialPagesLimit(1500, false)).toBe(750);
      expect(calculateOfficialPagesLimit(2501, false)).toBe(1250);
      expect(calculateOfficialPagesLimit(1, false)).toBe(0);
      expect(calculateOfficialPagesLimit(0, false)).toBe(0);
    });

    it('defaults onlyOfficial to false', () => {
      expect(calculateOfficialPagesLimit(2500)).toBe(1250);
      expect(calculateOfficialPagesLimit(2000)).toBe(1000);
    });

    it('allocates 100% of limit to official pages when onlyOfficial is true', () => {
      expect(calculateOfficialPagesLimit(2500, true)).toBe(2500);
      expect(calculateOfficialPagesLimit(1500, true)).toBe(1500);
      expect(calculateOfficialPagesLimit(1, true)).toBe(1);
    });

    it('returns null when totalLimit is null', () => {
      expect(calculateOfficialPagesLimit(null, false)).toBeNull();
      expect(calculateOfficialPagesLimit(null, true)).toBeNull();
      expect(calculateOfficialPagesLimit(null)).toBeNull();
    });
  });

  it('allocates at most 50% of quota to official pages, preserving remaining 50% for discovery', async () => {
    const totalLimit = 100;
    const officialLimit = calculateOfficialPagesLimit(totalLimit, false);
    expect(officialLimit).toBe(50);

    const seenAdIds = new Set<string>();

    // Simular fase 3: páginas oficiales con 80 anuncios disponibles
    const officialAds: MetaAdItem[] = Array.from({ length: 80 }, (_, i) => ({
      id: `off_${i}`,
      page_id: 'official_page_1',
      page_name: 'Página Oficial',
      currency: 'ARS',
    }));

    for (const ad of officialAds) {
      if (officialLimit !== null && seenAdIds.size >= officialLimit) break;
      seenAdIds.add(ad.id);
    }

    // Se detuvo exactamente en 50 anuncios (50% del total)
    expect(seenAdIds.size).toBe(50);

    // Simular fase 4: barrido de términos amplios con anuncios no oficiales
    const discoveryAds: MetaAdItem[] = Array.from({ length: 80 }, (_, i) => ({
      id: `disc_${i}`,
      page_id: 'satelite_page_1',
      page_name: 'Página Satélite',
      currency: 'ARS',
    }));

    for (const ad of discoveryAds) {
      if (seenAdIds.size >= totalLimit) break;
      seenAdIds.add(ad.id);
    }

    // El total alcanzó 100 con 50 oficiales y 50 de descubrimiento
    expect(seenAdIds.size).toBe(100);
    const officialCount = Array.from(seenAdIds).filter((id) => id.startsWith('off_')).length;
    const discoveryCount = Array.from(seenAdIds).filter((id) => id.startsWith('disc_')).length;
    expect(officialCount).toBe(50);
    expect(discoveryCount).toBe(50);
  });
});
