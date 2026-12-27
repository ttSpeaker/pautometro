export interface MetaAdItem {
  id: string;
  ad_creation_time?: string | undefined;
  ad_delivery_start_time?: string | undefined;
  ad_delivery_stop_time?: string | undefined;
  ad_creative_bodies?: string[] | undefined;
  ad_creative_link_captions?: string[] | undefined;
  ad_creative_link_descriptions?: string[] | undefined;
  ad_creative_link_titles?: string[] | undefined;
  ad_snapshot_url?: string | undefined;
  page_id: string;
  page_name: string;
  bylines?: string | undefined;
  currency?: string | undefined;
  spend?: {
    lower_bound?: string | undefined;
    upper_bound?: string | undefined;
  } | undefined;
  impressions?: {
    lower_bound?: string | undefined;
    upper_bound?: string | undefined;
  } | undefined;
  demographic_distribution?: Array<{
    percentage: string;
    age: string;
    gender: string;
  }> | undefined;
  region_distribution?: Array<{
    percentage: string;
    region: string;
  }> | undefined;
  delivery_by_region?: Array<{
    percentage: string;
    region: string;
  }> | undefined;
  publisher_platforms?: string[] | undefined;
}

export interface MetaAdsPaging {
  cursors?: {
    before?: string | undefined;
    after?: string | undefined;
  } | undefined;
  next?: string | undefined;
}

export interface MetaAdsResponse {
  data: MetaAdItem[];
  paging?: MetaAdsPaging | undefined;
  error?: MetaGraphError | undefined;
}

export interface MetaGraphError {
  message: string;
  type: string;
  code: number;
  error_subcode?: number | undefined;
  error_user_title?: string | undefined;
  error_user_msg?: string | undefined;
  fbtrace_id?: string | undefined;
}

export interface MetaClientConfig {
  /** Porcentaje del cupo de Meta desde el que se deja de pedir. Sin valor, no se corta. */
  maxUsagePercent?: number | undefined;
  accessToken?: string | undefined;
  apiVersion?: string | undefined;
  baseUrl?: string | undefined;
  maxRetries?: number | undefined;
  initialBackoffMs?: number | undefined;
  fetchFn?: typeof fetch | undefined;
}

export interface MetaAdsSearchParams {
  searchTerms?: string | undefined;
  searchPageIds?: string[] | undefined;
  adReachedCountries?: string[] | undefined;
  adType?: 'POLITICAL_AND_ISSUE_ADS' | 'ALL' | undefined;
  adActiveStatus?: 'ACTIVE' | 'ALL' | 'INACTIVE' | undefined;
  limit?: number | undefined;
  after?: string | undefined;
  adDeliveryDateMin?: string | undefined;
  adDeliveryDateMax?: string | undefined;
  fields?: string[] | undefined;
}
