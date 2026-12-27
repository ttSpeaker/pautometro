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

export const DEFAULT_BROAD_SEARCH_TERMS = [
  'de',
  'la',
  'argentina',
  'provincia',
] as const;

/** Espera anunciada por Meta desde la que no tiene sentido reintentar en la misma corrida. */
const MAX_WAIT_MINUTES = 5;

/** Uso del cupo que Meta informa en cada respuesta: porcentaje consumido y minutos hasta recuperar el acceso. */
export function parseMetaUsage(header: string | null): { percent: number; waitMinutes: number } {
  const usage = { percent: 0, waitMinutes: 0 };
  if (!header) return usage;
  let parsed: unknown;
  try {
    parsed = JSON.parse(header);
  } catch {
    return usage;
  }
  if (typeof parsed !== 'object' || parsed === null) return usage;
  for (const entry of Object.values(parsed).flat() as unknown[]) {
    if (typeof entry !== 'object' || entry === null) continue;
    const e = entry as Record<string, unknown>;
    const num = (key: string): number => (typeof e[key] === 'number' ? (e[key] as number) : 0);
    usage.percent = Math.max(usage.percent, num('call_count'), num('total_cputime'), num('total_time'));
    usage.waitMinutes = Math.max(usage.waitMinutes, num('estimated_time_to_regain_access'));
  }
  return usage;
}

export class MetaAdsClient {
  /** Motivo por el que ya no se le pide nada más a Meta en esta corrida. */
  quotaStop: string | null = null;
  private maxUsagePercent: number;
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
    this.maxUsagePercent = config.maxUsagePercent ?? Infinity;
    this.fetchFn = config.fetchFn ?? globalThis.fetch;
  }

  buildUrl(params: MetaAdsSearchParams): URL {
    const url = new URL(`${this.baseUrl}/${this.apiVersion}/ads_archive`);
    url.searchParams.set('access_token', this.accessToken);
    url.searchParams.set('ad_type', params.adType ?? 'POLITICAL_AND_ISSUE_ADS');
    url.searchParams.set('ad_active_status', params.adActiveStatus ?? 'ALL');

    const countries = params.adReachedCountries ?? ['AR'];
    url.searchParams.set('ad_reached_countries', JSON.stringify(countries));

    if (params.searchTerms && params.searchTerms.trim().length > 0) {
      url.searchParams.set('search_terms', params.searchTerms.trim());
    }
    if (params.searchPageIds && params.searchPageIds.length > 0) {
      url.searchParams.set('search_page_ids', JSON.stringify(params.searchPageIds));
    }
    if (params.limit !== undefined) {
      url.searchParams.set('limit', String(Math.min(params.limit, 500)));
    }
    if (params.after) {
      url.searchParams.set('after', params.after);
    }
    if (params.adDeliveryDateMin) {
      url.searchParams.set('ad_delivery_date_min', params.adDeliveryDateMin);
    }
    if (params.adDeliveryDateMax) {
      url.searchParams.set('ad_delivery_date_max', params.adDeliveryDateMax);
    }

    const fields = params.fields ?? DEFAULT_META_FIELDS;
    url.searchParams.set('fields', fields.join(','));

    return url;
  }

  async fetchWithRetry(url: URL): Promise<MetaAdsResponse> {
    if (this.quotaStop) throw new Error(this.quotaStop);
    let attempt = 0;

    while (attempt <= this.maxRetries) {
      const response = await this.fetchFn(url.toString(), {
        headers: { Accept: 'application/json' },
      });

      const body = (await response.json()) as MetaAdsResponse;

      // Rate limit check: status 429, Meta Graph error code 613 (calls exceeded limit),
      // code 17 (user request limit reached), or subcode 80004
      const isRateLimited =
        response.status === 429 ||
        body.error?.code === 613 ||
        body.error?.code === 17 ||
        body.error?.error_subcode === 80004;

      const usage = parseMetaUsage(response.headers.get('x-business-use-case-usage'));

      if (isRateLimited && usage.waitMinutes > MAX_WAIT_MINUTES) {
        this.quotaStop = `Meta rate limit: cupo agotado (${usage.percent}%), acceso estimado en ${usage.waitMinutes} minutos`;
        throw new Error(this.quotaStop);
      }

      if (isRateLimited) {
        if (attempt < this.maxRetries) {
          attempt++;
          const backoff = this.initialBackoffMs * Math.pow(2, attempt - 1);
          const jitter = Math.floor(Math.random() * 50);
          console.warn(
            `[Meta Client] Rate limit detectado (HTTP ${response.status} / Error Code ${body.error?.code ?? 'N/A'}). Esperando ${backoff + jitter}ms antes del reintento ${attempt}/${this.maxRetries}...`
          );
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

      // La página recién leída sirve; se corta antes de la siguiente para no agotar el cupo
      if (usage.percent >= this.maxUsagePercent) {
        this.quotaStop = `Meta rate limit: uso del cupo en ${usage.percent}%, se detiene antes de agotarlo`;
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
    maxPages = 100
  ): AsyncGenerator<MetaAdItem[], void, unknown> {
    const limit = params.limit ?? 250;
    let nextUrl: URL | undefined = this.buildUrl({
      limit,
      ...params,
    });
    let pageCount = 0;

    while (nextUrl && pageCount < maxPages) {
      const pageResult = await this.fetchWithRetry(nextUrl);

      if (!pageResult.data || pageResult.data.length === 0) {
        break;
      }

      yield pageResult.data;
      pageCount++;

      // Recorrido automático de paging.next
      if (pageResult.paging?.next) {
        nextUrl = new URL(pageResult.paging.next);
      } else if (pageResult.paging?.cursors?.after) {
        // Fallback a cursor after si next no está presente
        nextUrl = this.buildUrl({
          limit,
          ...params,
          after: pageResult.paging.cursors.after,
        });
      } else {
        break;
      }
    }
  }

  async fetchPagedAds(
    params: MetaAdsSearchParams = {},
    maxPages = 100
  ): Promise<MetaAdItem[]> {
    const allAds: MetaAdItem[] = [];
    for await (const page of this.iterateAds(params, maxPages)) {
      allAds.push(...page);
    }
    return allAds;
  }

  /**
   * Realiza el barrido general de Argentina iterando sobre términos amplios en español con limit=250,
   * recorriendo paging.next y deduplicando por id hasta maxAds (META_INGEST_LIMIT).
   */
  async *iterateBroadSweep(options: {
    terms?: readonly string[] | string[] | undefined;
    limitPerRequest?: number | undefined;
    maxAds?: number | null | undefined;
    maxPagesPerTerm?: number | undefined;
    adDeliveryDateMin?: string | undefined;
    adDeliveryDateMax?: string | undefined;
    fields?: string[] | undefined;
  } = {}): AsyncGenerator<MetaAdItem, void, unknown> {
    const terms = options.terms ?? DEFAULT_BROAD_SEARCH_TERMS;
    const limitPerRequest = options.limitPerRequest ?? 250;
    const maxAds = options.maxAds ?? null;
    const maxPages = options.maxPagesPerTerm ?? 100;
    const seenIds = new Set<string>();

    for (const term of terms) {
      if (maxAds !== null && seenIds.size >= maxAds) {
        break;
      }

      for await (const page of this.iterateAds(
        {
          searchTerms: term,
          adReachedCountries: ['AR'],
          adType: 'POLITICAL_AND_ISSUE_ADS',
          adActiveStatus: 'ALL',
          fields: options.fields ?? DEFAULT_META_FIELDS,
          limit: limitPerRequest,
          adDeliveryDateMin: options.adDeliveryDateMin,
          adDeliveryDateMax: options.adDeliveryDateMax,
        },
        maxPages
      )) {
        for (const item of page) {
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            yield item;
            if (maxAds !== null && seenIds.size >= maxAds) {
              return;
            }
          }
        }
      }
    }
  }

  /**
   * Consulta cuentas oficiales en lotes de hasta 10 IDs usando search_page_ids (sin search_terms)
   * y ad_active_status=ALL con limit=250, recorriendo paging.next y deduplicando por id.
   */
  async *iterateOfficialPages(
    pageIds: string[],
    options: {
      batchSize?: number | undefined;
      limitPerRequest?: number | undefined;
      maxAds?: number | null | undefined;
      maxPagesPerBatch?: number | undefined;
      adDeliveryDateMin?: string | undefined;
      adDeliveryDateMax?: string | undefined;
      fields?: string[] | undefined;
    } = {}
  ): AsyncGenerator<MetaAdItem, void, unknown> {
    const batchSize = Math.min(Math.max(1, options.batchSize ?? 10), 10);
    const limitPerRequest = options.limitPerRequest ?? 250;
    const maxAds = options.maxAds ?? null;
    const maxPages = options.maxPagesPerBatch ?? 100;
    const seenIds = new Set<string>();

    for (let i = 0; i < pageIds.length; i += batchSize) {
      if (maxAds !== null && seenIds.size >= maxAds) {
        break;
      }

      const batch = pageIds.slice(i, i + batchSize);
      for await (const page of this.iterateAds(
        {
          searchPageIds: batch,
          adReachedCountries: ['AR'],
          adType: 'POLITICAL_AND_ISSUE_ADS',
          adActiveStatus: 'ALL',
          fields: options.fields ?? DEFAULT_META_FIELDS,
          limit: limitPerRequest,
          adDeliveryDateMin: options.adDeliveryDateMin,
          adDeliveryDateMax: options.adDeliveryDateMax,
        },
        maxPages
      )) {
        for (const item of page) {
          if (!seenIds.has(item.id)) {
            seenIds.add(item.id);
            yield item;
            if (maxAds !== null && seenIds.size >= maxAds) {
              return;
            }
          }
        }
      }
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
    // ad_snapshot_url trae el access_token de la API: nunca se persiste, ni en ad_url ni en raw_payload
    const adUrl = `https://www.facebook.com/ads/library/?id=${item.id}`;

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
      rawPayload: { ...item, ad_snapshot_url: adUrl },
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
