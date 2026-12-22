import type { NormalizedAd, NormalizedAdvertiser } from '../types.js';
import type {
  MetaAdItem,
  MetaAdsResponse,
  MetaAdsSearchParams,
  MetaClientConfig,
} from './types.js';
import { FxService } from '../fx/fx-service.js';
import type { FxRateType } from '../fx/types.js';
import { computeCreativeHash } from '@gastos/shared';

export const DEFAULT_META_FIELDS = [
  'id',
  'page_id',
  'page_name',
  'bylines',
  'currency',
  'spend',
  'impressions',
  'ad_creation_time',
  'ad_delivery_start_time',
  'ad_delivery_stop_time',
  'ad_creative_bodies',
  'ad_creative_link_titles',
  'ad_creative_link_descriptions',
  'ad_snapshot_url',
  'publisher_platforms',
  'demographic_distribution',
  'delivery_by_region',
];

export class MetaAdsClient {
  private accessToken: string;
  private apiVersion: string;
  private baseUrl: string;
  private maxRetries: number;
  private initialBackoffMs: number;
  private fetchFn: typeof fetch;

  constructor(config: MetaClientConfig = {}) {
    this.accessToken = config.accessToken ?? process.env['META_ACCESS_TOKEN'] ?? '';
    this.apiVersion = config.apiVersion ?? 'v21.0';
    this.baseUrl = config.baseUrl ?? 'https://graph.facebook.com';
    this.maxRetries = config.maxRetries ?? 3;
    this.initialBackoffMs = config.initialBackoffMs ?? 500;
    this.fetchFn = config.fetchFn ?? globalThis.fetch;
  }

  buildUrl(params: MetaAdsSearchParams): URL {
    const url = new URL(`${this.baseUrl}/${this.apiVersion}/ads_archive`);
    url.searchParams.set('access_token', this.accessToken);
    url.searchParams.set('ad_type', params.adType ?? 'POLITICAL_AND_ISSUE_ADS');

    const countries = params.adReachedCountries ?? ['AR'];
    url.searchParams.set('ad_reached_countries', JSON.stringify(countries));

    if (params.searchTerms) {
      url.searchParams.set('search_terms', params.searchTerms);
    }
    if (params.searchPageIds && params.searchPageIds.length > 0) {
      url.searchParams.set('search_page_ids', JSON.stringify(params.searchPageIds));
    }
    if (params.limit) {
      url.searchParams.set('limit', String(Math.min(params.limit, 100)));
    }
    if (params.after) {
      url.searchParams.set('after', params.after);
    }

    const fields = params.fields ?? DEFAULT_META_FIELDS;
    url.searchParams.set('fields', fields.join(','));

    return url;
  }

  async fetchWithRetry(url: URL): Promise<MetaAdsResponse> {
    let attempt = 0;

    while (attempt <= this.maxRetries) {
      const response = await this.fetchFn(url.toString(), {
        headers: { Accept: 'application/json' },
      });

      const body = (await response.json()) as MetaAdsResponse;

      // Rate limit check: status 429 or Meta Graph error code 613 (Calls to this api have exceeded the rate limit)
      const isRateLimited =
        response.status === 429 ||
        body.error?.code === 613 ||
        body.error?.error_subcode === 80004;

      if (isRateLimited) {
        if (attempt < this.maxRetries) {
          attempt++;
          const backoff = this.initialBackoffMs * Math.pow(2, attempt - 1);
          const jitter = Math.floor(Math.random() * 100);
          await new Promise((resolve) => setTimeout(resolve, backoff + jitter));
          continue;
        } else {
          throw new Error(
            `Meta API request failed after ${this.maxRetries} retries due to rate limit.`
          );
        }
      }

      if (body.error) {
        throw new Error(
          `Meta Graph API Error [${body.error.code}]: ${body.error.message}`
        );
      }

      return body;
    }

    throw new Error(`Meta API request failed after ${this.maxRetries} retries.`);
  }

  async getAdsPage(params: MetaAdsSearchParams = {}): Promise<MetaAdsResponse> {
    const url = this.buildUrl(params);
    return this.fetchWithRetry(url);
  }

  async *iterateAds(
    params: MetaAdsSearchParams = {},
    maxPages = 10
  ): AsyncGenerator<MetaAdItem[], void, unknown> {
    let currentAfter = params.after;
    let pageCount = 0;

    while (pageCount < maxPages) {
      const pageResult = await this.getAdsPage({
        ...params,
        after: currentAfter,
      });

      if (!pageResult.data || pageResult.data.length === 0) {
        break;
      }

      yield pageResult.data;
      pageCount++;

      const nextCursor = pageResult.paging?.cursors?.after;
      if (!nextCursor || nextCursor === currentAfter) {
        break;
      }
      currentAfter = nextCursor;
    }
  }

  normalizeAd(
    item: MetaAdItem,
    fxService?: FxService | undefined,
    fxRateType: FxRateType = 'mep'
  ): NormalizedAd {
    const isArs = item.currency === 'ARS';
    const isUsd = item.currency === 'USD';

    const minSpend = item.spend?.lower_bound ? parseFloat(item.spend.lower_bound) : undefined;
    const maxSpend = item.spend?.upper_bound ? parseFloat(item.spend.upper_bound) : undefined;

    const minImpressions = item.impressions?.lower_bound;
    const maxImpressions = item.impressions?.upper_bound;
    const impressionsBucket = minImpressions && maxImpressions
      ? `${minImpressions}-${maxImpressions}`
      : minImpressions ?? undefined;

    const geoIncluded = (item.delivery_by_region || item.region_distribution)?.map((r) => r.region);

    let minUsdHistorical: number | undefined;
    let maxUsdHistorical: number | undefined;
    let fxRateApplied: number | undefined;
    let fxRateDate: string | undefined;

    const servedDate = item.ad_delivery_start_time || item.ad_creation_time;
    if (isArs && fxService && servedDate) {
      if (minSpend !== undefined) {
        const convMin = fxService.convertArsToUsd(minSpend, servedDate, fxRateType);
        minUsdHistorical = convMin.amountUsd;
        fxRateApplied = convMin.rateUsed;
        fxRateDate = convMin.rateDate;
      }
      if (maxSpend !== undefined) {
        const convMax = fxService.convertArsToUsd(maxSpend, servedDate, fxRateType);
        maxUsdHistorical = convMax.amountUsd;
        if (!fxRateApplied) {
          fxRateApplied = convMax.rateUsed;
          fxRateDate = convMax.rateDate;
        }
      }
    } else if (isUsd) {
      minUsdHistorical = minSpend;
      maxUsdHistorical = maxSpend;
    }

    const bodyText = item.ad_creative_bodies?.[0];
    const titleText = item.ad_creative_link_titles?.[0];
    const creativeHash = computeCreativeHash(bodyText ?? '', titleText ?? '');
    const adUrl = item.ad_snapshot_url || `https://www.facebook.com/ads/library/?id=${item.id}`;

    return {
      id: `meta:${item.id}`,
      platform: 'meta',
      platformAdId: item.id,
      advertiserId: `meta:${item.page_id}`,
      bodyText,
      titleText,
      creativeHash: creativeHash ?? undefined,
      adUrl,
      impressionsBucket,
      spendRangeMinArs: isArs ? minSpend : undefined,
      spendRangeMaxArs: isArs ? maxSpend : undefined,
      spendRangeMinUsd: isUsd ? minSpend : undefined,
      spendRangeMaxUsd: isUsd ? maxSpend : undefined,
      spendRangeMinUsdHistorical: minUsdHistorical,
      spendRangeMaxUsdHistorical: maxUsdHistorical,
      fxRateApplied,
      fxRateDate,
      firstServed: item.ad_delivery_start_time ? new Date(item.ad_delivery_start_time) : undefined,
      lastServed: item.ad_delivery_stop_time ? new Date(item.ad_delivery_stop_time) : undefined,
      geoTargetingIncluded: geoIncluded,
      rawPayload: item as unknown as Record<string, unknown>,
    };
  }

  normalizeAdvertiser(item: MetaAdItem): NormalizedAdvertiser {
    const isArs = item.currency === 'ARS';
    const isUsd = item.currency === 'USD';
    const minSpend = item.spend?.lower_bound ? parseFloat(item.spend.lower_bound) : 0;

    return {
      id: `meta:${item.page_id}`,
      platform: 'meta',
      platformId: item.page_id,
      name: item.page_name,
      byline: item.bylines,
      regions: ['AR'],
      totalCreatives: 1,
      spendArs: isArs ? minSpend : 0,
      spendUsd: isUsd ? minSpend : 0,
    };
  }
}
