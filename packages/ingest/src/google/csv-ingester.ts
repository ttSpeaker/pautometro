import fs from 'node:fs';
import { parse } from 'csv-parse';
import type { NormalizedAdvertiser, NormalizedAd, NormalizedWeeklySpend } from '../types.js';
import type { GoogleAdvertiserStatsRow, GoogleCreativeStatsRow, GoogleWeeklySpendRow } from './types.js';
import { FxService } from '../fx/fx-service.js';
import type { FxRateType } from '../fx/types.js';

export interface ParseOptions {
  regionFilter?: string | undefined; // Default: 'AR'
  limit?: number | undefined;
  fxService?: FxService | undefined;
  fxRateType?: FxRateType | undefined;
}

export function isArgentinaAdvertiser(row: GoogleAdvertiserStatsRow, regionFilter = 'AR'): boolean {
  if (row.Regions && row.Regions.split(',').map((r) => r.trim()).includes(regionFilter)) {
    return true;
  }
  const spendArs = parseFloat(row.Spend_ARS ?? '0');
  return spendArs > 0;
}

export function normalizeGoogleAdvertiser(
  row: GoogleAdvertiserStatsRow,
  historicalUsdSpend?: number | undefined
): NormalizedAdvertiser {
  const publicIds = row.Public_IDs_List
    ? row.Public_IDs_List.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined;
  const regions = row.Regions
    ? row.Regions.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined;
  const elections = row.Elections
    ? row.Elections.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined;

  return {
    id: `google:${row.Advertiser_ID}`,
    platform: 'google',
    platformId: row.Advertiser_ID,
    name: row.Advertiser_Name || 'Desconocido',
    publicIdsList: publicIds,
    regions: regions,
    elections: elections,
    totalCreatives: parseInt(row.Total_Creatives ?? '0', 10) || 0,
    spendArs: parseFloat(row.Spend_ARS ?? '0') || 0,
    spendUsd: parseFloat(row.Spend_USD ?? '0') || 0,
    spendUsdHistorical: historicalUsdSpend,
  };
}

export function normalizeGoogleAd(
  row: GoogleCreativeStatsRow,
  fxService?: FxService | undefined,
  fxRateType: FxRateType = 'oficial'
): NormalizedAd {
  const minArs = row.Spend_Range_Min_ARS ? parseFloat(row.Spend_Range_Min_ARS) : undefined;
  const maxArs = row.Spend_Range_Max_ARS ? parseFloat(row.Spend_Range_Max_ARS) : undefined;
  const minUsd = row.Spend_Range_Min_USD ? parseFloat(row.Spend_Range_Min_USD) : undefined;
  const maxUsd = row.Spend_Range_Max_USD ? parseFloat(row.Spend_Range_Max_USD) : undefined;

  const servedDate = row.First_Served_Timestamp || row.Date_Range_Start;
  let minUsdHistorical: number | undefined;
  let maxUsdHistorical: number | undefined;
  let fxRateApplied: number | undefined;
  let fxRateDate: string | undefined;

  if (fxService && servedDate) {
    if (minArs !== undefined) {
      const convMin = fxService.convertArsToUsd(minArs, servedDate, fxRateType);
      minUsdHistorical = convMin.amountUsd;
      fxRateApplied = convMin.rateUsed;
      fxRateDate = convMin.rateDate;
    }
    if (maxArs !== undefined) {
      const convMax = fxService.convertArsToUsd(maxArs, servedDate, fxRateType);
      maxUsdHistorical = convMax.amountUsd;
      if (!fxRateApplied) {
        fxRateApplied = convMax.rateUsed;
        fxRateDate = convMax.rateDate;
      }
    }
  }

  return {
    id: `google:${row.Ad_ID}`,
    platform: 'google',
    platformAdId: row.Ad_ID,
    advertiserId: `google:${row.Advertiser_ID}`,
    adUrl: row.Ad_URL,
    adType: row.Ad_Type,
    impressionsBucket: row.Impressions,
    spendRangeMinArs: minArs,
    spendRangeMaxArs: maxArs,
    spendRangeMinUsd: minUsd,
    spendRangeMaxUsd: maxUsd,
    spendRangeMinUsdHistorical: minUsdHistorical,
    spendRangeMaxUsdHistorical: maxUsdHistorical,
    fxRateApplied,
    fxRateDate,
    firstServed: row.First_Served_Timestamp ? new Date(row.First_Served_Timestamp) : undefined,
    lastServed: row.Last_Served_Timestamp ? new Date(row.Last_Served_Timestamp) : undefined,
    numOfDays: row.Num_of_Days ? parseInt(row.Num_of_Days, 10) : undefined,
    ageTargeting: row.Age_Targeting ? row.Age_Targeting.split(',').map((s) => s.trim()) : undefined,
    genderTargeting: row.Gender_Targeting ? row.Gender_Targeting.split(',').map((s) => s.trim()) : undefined,
    geoTargetingIncluded: row.Geo_Targeting_Included ? row.Geo_Targeting_Included.split(',').map((s) => s.trim()) : undefined,
    geoTargetingExcluded: row.Geo_Targeting_Excluded ? row.Geo_Targeting_Excluded.split(',').map((s) => s.trim()) : undefined,
    isFundedByGrants: row.Is_Funded_By_Google_Ad_Grants?.toLowerCase() === 'true',
    rawPayload: row as unknown as Record<string, unknown>,
  };
}

export async function parseGoogleAdvertisersStream(
  inputStream: NodeJS.ReadableStream,
  options: ParseOptions = {}
): Promise<NormalizedAdvertiser[]> {
  const region = options.regionFilter ?? 'AR';
  const limit = options.limit ?? Infinity;
  const results: NormalizedAdvertiser[] = [];

  const parser = inputStream.pipe(
    parse({
      columns: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
    })
  );

  for await (const record of parser) {
    const row = record as GoogleAdvertiserStatsRow;
    if (isArgentinaAdvertiser(row, region)) {
      results.push(normalizeGoogleAdvertiser(row));
      if (results.length >= limit) {
        break;
      }
    }
  }

  return results;
}

export async function parseGoogleAdvertisersFile(
  filePath: string,
  options: ParseOptions = {}
): Promise<NormalizedAdvertiser[]> {
  const stream = fs.createReadStream(filePath);
  return parseGoogleAdvertisersStream(stream, options);
}

export async function parseGoogleWeeklySpendStream(
  inputStream: NodeJS.ReadableStream,
  options: { fxService?: FxService | undefined; fxRateType?: FxRateType | undefined } = {}
): Promise<NormalizedWeeklySpend[]> {
  const fxService = options.fxService ?? new FxService();
  const fxRateType = options.fxRateType ?? 'oficial';
  const results: NormalizedWeeklySpend[] = [];

  const parser = inputStream.pipe(
    parse({
      columns: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
    })
  );

  for await (const record of parser) {
    const row = record as GoogleWeeklySpendRow;
    const spendArs = parseFloat(row.Spend_ARS ?? '0') || 0;
    const spendUsd = parseFloat(row.Spend_USD ?? '0') || 0;

    if (spendArs > 0) {
      const conv = fxService.convertArsToUsd(spendArs, row.Week_Start_Date, fxRateType);
      results.push({
        advertiserId: `google:${row.Advertiser_ID}`,
        weekStartDate: row.Week_Start_Date,
        spendArs,
        spendUsd,
        spendUsdHistorical: conv.amountUsd,
        fxRateApplied: conv.rateUsed,
      });
    }
  }

  return results;
}

export async function parseGoogleWeeklySpendFile(
  filePath: string,
  options: { fxService?: FxService | undefined; fxRateType?: FxRateType | undefined } = {}
): Promise<NormalizedWeeklySpend[]> {
  const stream = fs.createReadStream(filePath);
  return parseGoogleWeeklySpendStream(stream, options);
}
