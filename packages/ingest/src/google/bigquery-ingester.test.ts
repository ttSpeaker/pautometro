import { describe, it, expect, vi } from 'vitest';
import { GoogleBigQueryIngester, type BigQueryClientInterface } from './bigquery-ingester.js';
import type { GoogleAdvertiserStatsRow } from './types.js';

describe('Google BigQuery Ingester', () => {
  it('builds appropriate SQL query for Argentina advertisers', () => {
    const ingester = new GoogleBigQueryIngester();
    const sql = ingester.buildAdvertiserQuery('AR');

    expect(sql).toContain('bigquery-public-data.google_political_ads.advertiser_stats');
    expect(sql).toContain("regions LIKE '%AR%'");
    expect(sql).toContain('spend_ars > 0');
    expect(sql).toContain('ORDER BY spend_ars DESC');
  });

  it('builds appropriate SQL query for creatives', () => {
    const ingester = new GoogleBigQueryIngester();
    const sql = ingester.buildCreativesQuery('AR123', 50);

    expect(sql).toContain('bigquery-public-data.google_political_ads.creative_stats');
    expect(sql).toContain("advertiser_id = 'AR123'");
    expect(sql).toContain('LIMIT 50');

    const sqlNoLimit = ingester.buildCreativesQuery(undefined, null);
    expect(sqlNoLimit).not.toContain('LIMIT');
    expect(sqlNoLimit).toContain("regions LIKE '%AR%'");

    const sqlWithDates = ingester.buildCreativesQuery(undefined, 100, '2023-01-01', '2023-12-31');
    expect(sqlWithDates).toContain("first_served_timestamp >= TIMESTAMP('2023-01-01')");
    expect(sqlWithDates).toContain("first_served_timestamp <= TIMESTAMP('2023-12-31 23:59:59')");
  });

  it('fetches and normalizes advertisers using client interface', async () => {
    const mockRows: GoogleAdvertiserStatsRow[] = [
      {
        Advertiser_ID: 'AR001',
        Advertiser_Name: 'Partido Mock',
        Regions: 'AR',
        Spend_ARS: '1000000',
        Total_Creatives: '5',
      },
    ];

    const mockClient: BigQueryClientInterface = {
      query: vi.fn().mockResolvedValue([mockRows]),
    };

    const ingester = new GoogleBigQueryIngester(mockClient);
    const results = await ingester.fetchAdvertisers('AR');

    expect(mockClient.query).toHaveBeenCalledTimes(1);
    expect(results).toHaveLength(1);
    expect(results[0]?.id).toBe('google:AR001');
    expect(results[0]?.spendArs).toBe(1000000);
  });
});
