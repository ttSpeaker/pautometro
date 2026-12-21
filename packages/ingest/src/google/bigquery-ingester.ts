import type { NormalizedAdvertiser, NormalizedAd } from '../types.js';
import type { GoogleAdvertiserStatsRow, GoogleCreativeStatsRow } from './types.js';
import { normalizeGoogleAdvertiser, normalizeGoogleAd } from './csv-ingester.js';
import { FxService } from '../fx/fx-service.js';
import type { FxRateType } from '../fx/types.js';

export interface BigQueryClientInterface {
  query(sql: string, params?: Record<string, unknown>): Promise<[unknown[]]>;
}

export class GoogleBigQueryIngester {
  private client?: BigQueryClientInterface | undefined;
  private dataset = 'bigquery-public-data.google_political_ads';
  private fxService: FxService;

  constructor(
    client?: BigQueryClientInterface | undefined,
    dataset?: string | undefined,
    fxService?: FxService | undefined
  ) {
    this.client = client;
    if (dataset) this.dataset = dataset;
    this.fxService = fxService ?? new FxService();
  }

  buildAdvertiserQuery(region = 'AR'): string {
    return `
      SELECT
        advertiser_id AS Advertiser_ID,
        advertiser_name AS Advertiser_Name,
        public_ids_list AS Public_IDs_List,
        regions AS Regions,
        elections AS Elections,
        total_creatives AS Total_Creatives,
        spend_usd AS Spend_USD,
        spend_ars AS Spend_ARS
      FROM \`${this.dataset}.advertiser_stats\`
      WHERE (regions LIKE '%${region}%' OR spend_ars > 0)
      ORDER BY spend_ars DESC
    `.trim();
  }

  buildCreativesQuery(advertiserId?: string | undefined, limit = 100): string {
    let whereClause = "WHERE (regions LIKE '%AR%' OR spend_range_min_ars > 0)";
    if (advertiserId) {
      whereClause += ` AND advertiser_id = '${advertiserId}'`;
    }
    return `
      SELECT
        ad_id AS Ad_ID,
        ad_url AS Ad_URL,
        ad_type AS Ad_Type,
        regions AS Regions,
        advertiser_id AS Advertiser_ID,
        advertiser_name AS Advertiser_Name,
        date_range_start AS Date_Range_Start,
        date_range_end AS Date_Range_End,
        num_of_days AS Num_of_Days,
        impressions AS Impressions,
        first_served_timestamp AS First_Served_Timestamp,
        last_served_timestamp AS Last_Served_Timestamp,
        age_targeting AS Age_Targeting,
        gender_targeting AS Gender_Targeting,
        geo_targeting_included AS Geo_Targeting_Included,
        geo_targeting_excluded AS Geo_Targeting_Excluded,
        is_funded_by_google_ad_grants AS Is_Funded_By_Google_Ad_Grants,
        spend_range_min_usd AS Spend_Range_Min_USD,
        spend_range_max_usd AS Spend_Range_Max_USD,
        spend_range_min_ars AS Spend_Range_Min_ARS,
        spend_range_max_ars AS Spend_Range_Max_ARS
      FROM \`${this.dataset}.creative_stats\`
      ${whereClause}
      ORDER BY first_served_timestamp DESC
      LIMIT ${limit}
    `.trim();
  }

  async fetchAdvertisers(region = 'AR'): Promise<NormalizedAdvertiser[]> {
    if (!this.client) {
      throw new Error('BigQuery client not provided');
    }
    const sql = this.buildAdvertiserQuery(region);
    const [rows] = await this.client.query(sql);
    return (rows as GoogleAdvertiserStatsRow[]).map((row) => normalizeGoogleAdvertiser(row));
  }

  async fetchCreatives(
    advertiserId?: string | undefined,
    limit = 100,
    fxRateType: FxRateType = 'oficial'
  ): Promise<NormalizedAd[]> {
    if (!this.client) {
      throw new Error('BigQuery client not provided');
    }
    const sql = this.buildCreativesQuery(advertiserId, limit);
    const [rows] = await this.client.query(sql);
    return (rows as GoogleCreativeStatsRow[]).map((row) =>
      normalizeGoogleAd(row, this.fxService, fxRateType)
    );
  }
}
