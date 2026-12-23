import type { MetaAdItem, MetaAdsResponse } from './types.js';

export const MOCK_ARGENTINA_ADS: MetaAdItem[] = [
  {
    id: 'meta_ad_101',
    ad_creation_time: '2023-10-15T12:00:00Z',
    ad_delivery_start_time: '2023-10-15T14:00:00Z',
    ad_delivery_stop_time: '2023-10-22T23:59:00Z',
    ad_creative_bodies: ['Una Argentina distinta es imposible con los mismos de siempre. Votá La Libertad Avanza.'],
    page_id: 'page_lla_01',
    page_name: 'La Libertad Avanza',
    bylines: 'La Libertad Avanza Orden Nacional',
    currency: 'ARS',
    spend: {
      lower_bound: '1500000',
      upper_bound: '2000000',
    },
    impressions: {
      lower_bound: '500000',
      upper_bound: '1000000',
    },
    region_distribution: [
      { region: 'Buenos Aires', percentage: '0.40' },
      { region: 'Córdoba', percentage: '0.20' },
      { region: 'Santa Fe', percentage: '0.15' },
    ],
    publisher_platforms: ['facebook', 'instagram'],
  },
  {
    id: 'meta_ad_102',
    ad_creation_time: '2023-10-16T10:00:00Z',
    ad_delivery_start_time: '2023-10-16T11:00:00Z',
    ad_delivery_stop_time: '2023-10-21T20:00:00Z',
    ad_creative_bodies: ['Defendamos la educación pública y el trabajo argentino. Sergio Massa Presidente.'],
    page_id: 'page_uxp_01',
    page_name: 'Unión por la Patria',
    bylines: 'Alianza Unión por la Patria',
    currency: 'ARS',
    spend: {
      lower_bound: '2500000',
      upper_bound: '3000000',
    },
    impressions: {
      lower_bound: '1000000',
      upper_bound: '2000000',
    },
    region_distribution: [
      { region: 'Buenos Aires', percentage: '0.50' },
      { region: 'Ciudad de Buenos Aires', percentage: '0.20' },
    ],
    publisher_platforms: ['facebook', 'instagram'],
  },
  {
    id: 'meta_ad_103',
    ad_creation_time: '2023-10-17T09:00:00Z',
    ad_delivery_start_time: '2023-10-17T10:00:00Z',
    ad_delivery_stop_time: '2023-10-20T22:00:00Z',
    ad_creative_bodies: ['Es el momento de ordenar el país con coraje y decisión. Patricia Bullrich.'],
    page_id: 'page_jxc_01',
    page_name: 'Juntos por el Cambio',
    bylines: 'Alianza Juntos por el Cambio',
    currency: 'ARS',
    spend: {
      lower_bound: '1800000',
      upper_bound: '2200000',
    },
    impressions: {
      lower_bound: '750000',
      upper_bound: '1200000',
    },
    region_distribution: [
      { region: 'Buenos Aires', percentage: '0.35' },
      { region: 'Ciudad de Buenos Aires', percentage: '0.25' },
    ],
    publisher_platforms: ['facebook', 'instagram'],
  },
];

export interface MockTransportOptions {
  simulateRateLimitTimes?: number | undefined;
  pageSize?: number | undefined;
}

export function createMetaMockFetch(options: MockTransportOptions = {}): typeof fetch {
  let rateLimitCount = 0;
  const maxRateLimitTimes = options.simulateRateLimitTimes ?? 0;
  const pageSize = options.pageSize ?? 2;

  const mockFn = async (input: string | URL | Request): Promise<Response> => {
    const urlStr = typeof input === 'string' ? input : 'url' in input ? input.url : input.toString();
    const parsedUrl = new URL(urlStr);
    const after = parsedUrl.searchParams.get('after');

    if (rateLimitCount < maxRateLimitTimes) {
      rateLimitCount++;
      return new Response(
        JSON.stringify({
          error: {
            message: 'Calls to this api have exceeded the rate limit',
            type: 'OAuthException',
            code: 613,
            error_subcode: 80004,
          },
        }),
        {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    let startIndex = 0;
    if (after?.startsWith('cursor_page_')) {
      const pageNum = parseInt(after.replace('cursor_page_', ''), 10);
      if (!isNaN(pageNum)) {
        startIndex = (pageNum - 1) * pageSize;
      }
    }

    const items = MOCK_ARGENTINA_ADS.slice(startIndex, startIndex + pageSize);
    const hasNext = startIndex + pageSize < MOCK_ARGENTINA_ADS.length;

    const responsePayload: MetaAdsResponse = {
      data: items,
      paging: hasNext
        ? {
            cursors: {
              after: `cursor_page_${Math.floor(startIndex / pageSize) + 2}`,
            },
            next: `https://graph.facebook.com/v21.0/ads_archive?after=cursor_page_${Math.floor(startIndex / pageSize) + 2}`,
          }
        : undefined,
    };

    return new Response(JSON.stringify(responsePayload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  return mockFn as unknown as typeof fetch;
}
