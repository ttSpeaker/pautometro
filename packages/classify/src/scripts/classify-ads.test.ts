import { describe, it, expect } from 'vitest';
import {
  sortAdsBySpendPriority,
  buildPendingAdsQuery,
  buildPropagateQuery,
  buildReclassifyQuery,
  isBudgetError,
  type PrioritizedAdCandidate,
} from './classify-ads.js';

describe('Classification Queue Prioritization', () => {
  it('generates SQL query with correct spend and first_served DESC NULLS LAST ordering', () => {
    const query = buildPendingAdsQuery(30);

    expect(query).toContain('ORDER BY r.spend_range_max_usd_historical DESC NULLS LAST, r.first_served DESC');
    expect(query).toContain('LIMIT 30');
    expect(query).toContain('raw_ads r');
    expect(query).toContain('PARTITION BY r.advertiser_id, r.creative_hash');
    expect(query).toContain('WHERE text_rank = 1');
  });

  it('sorts candidates with highest spend first', () => {
    const candidates: PrioritizedAdCandidate[] = [
      { id: 'ad-low', advertiser_name: 'Anunciante A', spend_range_max_usd_historical: '15.50' },
      { id: 'ad-high', advertiser_name: 'Anunciante B', spend_range_max_usd_historical: '5420.00' },
      { id: 'ad-mid', advertiser_name: 'Anunciante C', spend_range_max_usd_historical: '320.00' },
    ];

    const sorted = sortAdsBySpendPriority(candidates);

    expect(sorted.map((c) => c.id)).toEqual(['ad-high', 'ad-mid', 'ad-low']);
  });

  it('places null or undefined spend candidates last (NULLS LAST)', () => {
    const candidates: PrioritizedAdCandidate[] = [
      { id: 'ad-null', advertiser_name: 'Anunciante A', spend_range_max_usd_historical: null },
      { id: 'ad-high', advertiser_name: 'Anunciante B', spend_range_max_usd_historical: 1000 },
      { id: 'ad-undefined', advertiser_name: 'Anunciante C', spend_range_max_usd_historical: undefined },
      { id: 'ad-low', advertiser_name: 'Anunciante D', spend_range_max_usd_historical: 50 },
    ];

    const sorted = sortAdsBySpendPriority(candidates);

    expect(sorted[0]?.id).toBe('ad-high');
    expect(sorted[1]?.id).toBe('ad-low');
    const lastTwo = [sorted[2]?.id, sorted[3]?.id];
    expect(lastTwo).toContain('ad-null');
    expect(lastTwo).toContain('ad-undefined');
  });

  it('breaks ties using first_served in descending order (newest first)', () => {
    const candidates: PrioritizedAdCandidate[] = [
      {
        id: 'ad-older',
        advertiser_name: 'Anunciante A',
        spend_range_max_usd_historical: 100,
        first_served: '2023-05-01T00:00:00Z',
      },
      {
        id: 'ad-newer',
        advertiser_name: 'Anunciante B',
        spend_range_max_usd_historical: 100,
        first_served: '2023-10-15T00:00:00Z',
      },
    ];

    const sorted = sortAdsBySpendPriority(candidates);

    expect(sorted.map((c) => c.id)).toEqual(['ad-newer', 'ad-older']);
  });

  it('reclassifies third-party stances from other models only, and never manual ones', () => {
    const query = buildReclassifyQuery(10, "x/model'1");
    expect(query).toContain("a.match_source IS DISTINCT FROM 'verified'");
    expect(query).toContain("x/model''1");
    expect(query).toContain('needs_review AND NOT already_done');
    expect(buildPropagateQuery()).toContain("t.classification_source <> 'manual'");
  });

  it('stops only on exhausted budget', () => {
    expect(isBudgetError({ status: 402 })).toBe(true);
    expect(isBudgetError(Object.assign(new Error('Key limit exceeded'), { status: 403 }))).toBe(true);
    expect(isBudgetError(Object.assign(new Error('Rate limit'), { status: 429 }))).toBe(false);
  });
});
