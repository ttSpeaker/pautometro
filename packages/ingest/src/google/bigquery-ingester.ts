import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';
import { BigQuery } from '@google-cloud/bigquery';
import type { NormalizedAdvertiser, NormalizedAd } from '../types.js';
import type { GoogleAdvertiserStatsRow, GoogleCreativeStatsRow } from './types.js';
import { normalizeGoogleAdvertiser, normalizeGoogleAd } from './csv-ingester.js';
import { FxService } from '../fx/fx-service.js';
import type { FxRateType } from '../fx/types.js';

export interface BigQueryClientInterface {
  query(queryOptions: string | { query: string; location?: string; params?: Record<string, unknown> }): Promise<[unknown[]]>;
}

function ensureEnvLoaded(): void {
  if (process.env['GCP_PROJECT_ID'] && process.env['GCP_SERVICE_ACCOUNT_JSON']) {
    return;
  }
  const envCandidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(process.cwd(), '../.env'),
  ];
  for (const cand of envCandidates) {
    if (fs.existsSync(cand)) {
      dotenv.config({ path: cand, override: true });
      break;
    }
  }
}

export function createBigQueryClient(): BigQueryClientInterface | undefined {
  ensureEnvLoaded();
  const raw = process.env['GCP_SERVICE_ACCOUNT_JSON']?.trim();
  let credentials: Record<string, unknown> | undefined;
  if (raw) {
    const clean =
      (raw.startsWith("'") && raw.endsWith("'")) ||
      (raw.startsWith('"') && raw.endsWith('"'))
        ? raw.slice(1, -1)
        : raw;
    try {
      credentials = JSON.parse(clean) as Record<string, unknown>;
    } catch {
      // ignore
    }
  }

  const projectId =
    process.env['GCP_PROJECT_ID'] || (credentials?.['project_id'] as string | undefined);
  if (!projectId && !credentials) {
    return undefined;
  }

  const options: Record<string, unknown> = {};
  if (projectId) {
    options['projectId'] = projectId;
  }
  if (credentials) {
    options['credentials'] = credentials;
  }

  return new BigQuery(options) as unknown as BigQueryClientInterface;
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
    this.client = client ?? createBigQueryClient();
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

  buildWeeklySpendQuery(): string {
    return `
      SELECT
        advertiser_id AS Advertiser_ID,
        advertiser_name AS Advertiser_Name,
        week_start_date AS Week_Start_Date,
        spend_ars AS Spend_ARS
      FROM \`${this.dataset}.advertiser_weekly_spend\`
      WHERE spend_ars > 0
      ORDER BY week_start_date ASC
    `.trim();
  }

  buildCreativesQuery(
    advertiserIds?: string[] | string | undefined,
    limit: number | null = 100,
    dateMin?: string | Date | undefined,
    dateMax?: string | Date | undefined
  ): string {
    let whereClause = "WHERE (regions LIKE '%AR%' OR spend_range_min_ars > 0)";
    if (advertiserIds) {
      if (Array.isArray(advertiserIds) && advertiserIds.length > 0) {
        const list = advertiserIds.map((id) => `'${id}'`).join(', ');
        whereClause += ` AND advertiser_id IN (${list})`;
      } else if (typeof advertiserIds === 'string' && advertiserIds) {
        whereClause += ` AND advertiser_id = '${advertiserIds}'`;
      }
    }

    if (dateMin) {
      const minStr = typeof dateMin === 'string' ? dateMin : dateMin.toISOString().slice(0, 10);
      // Por última entrega: un aviso viejo que sigue activo cambia de gasto y tiene que volver a leerse
      whereClause += ` AND last_served_timestamp >= TIMESTAMP('${minStr}')`;
    }
    if (dateMax) {
      const maxStr = typeof dateMax === 'string' ? dateMax : dateMax.toISOString().slice(0, 10);
      whereClause += ` AND first_served_timestamp <= TIMESTAMP('${maxStr} 23:59:59')`;
    }

    const limitClause = limit !== null && limit !== undefined ? `\n      LIMIT ${limit}` : '';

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
      ORDER BY first_served_timestamp DESC${limitClause}
    `.trim();
  }

  async fetchAdvertisers(region = 'AR'): Promise<NormalizedAdvertiser[]> {
    if (!this.client) {
      throw new Error('BigQuery client not provided');
    }
    const sql = this.buildAdvertiserQuery(region);
    const [rows] = await this.client.query({ query: sql, location: 'US' });
    return (rows as GoogleAdvertiserStatsRow[]).map((row) => normalizeGoogleAdvertiser(row));
  }

  async fetchWeeklySpends(): Promise<
    Array<{
      advertiserId: string;
      advertiserName: string;
      weekStartDate: string;
      spendArs: number;
    }>
  > {
    if (!this.client) {
      throw new Error('BigQuery client not provided');
    }
    const sql = this.buildWeeklySpendQuery();
    const [rows] = await this.client.query({ query: sql, location: 'US' });
    return (
      rows as Array<{
        Advertiser_ID: string;
        Advertiser_Name: string;
        Week_Start_Date: unknown;
        Spend_ARS: unknown;
      }>
    ).map((row) => {
      const dateVal =
        typeof row.Week_Start_Date === 'object' && row.Week_Start_Date !== null && 'value' in row.Week_Start_Date
          ? String((row.Week_Start_Date as { value: unknown }).value)
          : String(row.Week_Start_Date ?? '');
      return {
        advertiserId: `google:${row.Advertiser_ID}`,
        advertiserName: String(row.Advertiser_Name || 'Desconocido'),
        weekStartDate: dateVal,
        spendArs: parseFloat(String(row.Spend_ARS ?? '0')) || 0,
      };
    });
  }

  async fetchCreatives(
    advertiserIds?: string[] | string | undefined,
    limit: number | null = 100,
    fxRateType: FxRateType = 'oficial',
    dateMin?: string | Date | undefined,
    dateMax?: string | Date | undefined
  ): Promise<NormalizedAd[]> {
    if (!this.client) {
      throw new Error('BigQuery client not provided');
    }
    const sql = this.buildCreativesQuery(advertiserIds, limit, dateMin, dateMax);
    const [rows] = await this.client.query({ query: sql, location: 'US' });
    return (rows as GoogleCreativeStatsRow[]).map((row) =>
      normalizeGoogleAd(row, this.fxService, fxRateType)
    );
  }
}
