import fs from 'node:fs';
import { parse } from 'csv-parse';
import type { NormalizedAdvertiser, NormalizedAd, NormalizedWeeklySpend } from '../types.js';
import type { GoogleAdvertiserStatsRow, GoogleCreativeStatsRow, GoogleWeeklySpendRow } from './types.js';
import { FxService } from '../fx/fx-service.js';
import type { FxRateType } from '../fx/types.js';

export interface ParseOptions {
  regionFilter?: string | undefined; // Default: 'AR'
  limit?: number | null | undefined;
  fxService?: FxService | undefined;
  fxRateType?: FxRateType | undefined;
  dateMin?: string | undefined;
  dateMax?: string | undefined;
}

function toRawString(val: unknown): string | undefined {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'object' && 'value' in val) {
    return String((val as { value: unknown }).value);
  }
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function toRawNumber(val: unknown): number | undefined {
  if (val === null || val === undefined) return undefined;
  if (typeof val === 'number') return val;
  const parsed = parseFloat(String(val));
  return isNaN(parsed) ? undefined : parsed;
}

export function isArgentinaAdvertiser(row: GoogleAdvertiserStatsRow, regionFilter = 'AR'): boolean {
  if (row.Regions && String(row.Regions).split(',').map((r) => r.trim()).includes(regionFilter)) {
    return true;
  }
  const spendArs = toRawNumber(row.Spend_ARS) ?? 0;
  return spendArs > 0;
}

export function normalizeGoogleAdvertiser(
  row: GoogleAdvertiserStatsRow,
  historicalUsdSpend?: number | undefined
): NormalizedAdvertiser {
  const rawPublicIds = toRawString(row.Public_IDs_List);
  const rawRegions = toRawString(row.Regions);
  const rawElections = toRawString(row.Elections);

  const publicIds = rawPublicIds
    ? rawPublicIds.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined;
  const regions = rawRegions
    ? rawRegions.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined;
  const elections = rawElections
    ? rawElections.split(',').map((s) => s.trim()).filter(Boolean)
    : undefined;

  return {
    id: `google:${row.Advertiser_ID}`,
    platform: 'google',
    platformId: String(row.Advertiser_ID),
    name: String(row.Advertiser_Name || 'Desconocido'),
    publicIdsList: publicIds,
    regions: regions,
    elections: elections,
    totalCreatives: Math.round(toRawNumber(row.Total_Creatives) ?? 0),
    spendArs: toRawNumber(row.Spend_ARS) ?? 0,
    spendUsd: toRawNumber(row.Spend_USD) ?? 0,
    spendUsdHistorical: historicalUsdSpend,
  };
}

export function normalizeGoogleAd(
  row: GoogleCreativeStatsRow,
  fxService?: FxService | undefined,
  fxRateType: FxRateType = 'oficial'
): NormalizedAd {
  const minArs = toRawNumber(row.Spend_Range_Min_ARS);
  const maxArs = toRawNumber(row.Spend_Range_Max_ARS);
  const minUsd = toRawNumber(row.Spend_Range_Min_USD);
  const maxUsd = toRawNumber(row.Spend_Range_Max_USD);

  const servedDate = toRawString(row.First_Served_Timestamp) || toRawString(row.Date_Range_Start);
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

  const firstServedStr = toRawString(row.First_Served_Timestamp);
  const lastServedStr = toRawString(row.Last_Served_Timestamp);
  const ageTargetingStr = toRawString(row.Age_Targeting);
  const genderTargetingStr = toRawString(row.Gender_Targeting);
  const geoIncStr = toRawString(row.Geo_Targeting_Included);
  const geoExcStr = toRawString(row.Geo_Targeting_Excluded);

  return {
    id: `google:${row.Ad_ID}`,
    platform: 'google',
    platformAdId: String(row.Ad_ID),
    advertiserId: `google:${row.Advertiser_ID}`,
    adUrl: toRawString(row.Ad_URL),
    adType: toRawString(row.Ad_Type),
    impressionsBucket: toRawString(row.Impressions),
    spendRangeMinArs: minArs,
    spendRangeMaxArs: maxArs,
    spendRangeMinUsd: minUsd,
    spendRangeMaxUsd: maxUsd,
    spendRangeMinUsdHistorical: minUsdHistorical,
    spendRangeMaxUsdHistorical: maxUsdHistorical,
    fxRateApplied,
    fxRateDate,
    firstServed: firstServedStr ? new Date(firstServedStr) : undefined,
    lastServed: lastServedStr ? new Date(lastServedStr) : undefined,
    numOfDays: toRawNumber(row.Num_of_Days),
    ageTargeting: ageTargetingStr ? ageTargetingStr.split(',').map((s) => s.trim()) : undefined,
    genderTargeting: genderTargetingStr ? genderTargetingStr.split(',').map((s) => s.trim()) : undefined,
    geoTargetingIncluded: geoIncStr ? geoIncStr.split(',').map((s) => s.trim()) : undefined,
    geoTargetingExcluded: geoExcStr ? geoExcStr.split(',').map((s) => s.trim()) : undefined,
    isFundedByGrants: toRawString(row.Is_Funded_By_Google_Ad_Grants)?.toLowerCase() === 'true',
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

export async function parseGoogleCreativesStream(
  inputStream: NodeJS.ReadableStream,
  options: ParseOptions = {}
): Promise<NormalizedAd[]> {
  const region = options.regionFilter ?? 'AR';
  const limit = options.limit ?? Infinity;
  const fxService = options.fxService ?? new FxService();
  const fxRateType = options.fxRateType ?? 'oficial';
  const results: NormalizedAd[] = [];

  const parser = inputStream.pipe(
    parse({
      columns: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
    })
  );

  for await (const record of parser) {
    const row = record as GoogleCreativeStatsRow;
    const isAr =
      (row.Regions && row.Regions.split(',').map((r) => r.trim()).includes(region)) ||
      parseFloat(row.Spend_Range_Min_ARS ?? '0') > 0;

    if (isAr) {
      const servedDate = toRawString(row.First_Served_Timestamp) || toRawString(row.Date_Range_Start);
      const servedDateStr = servedDate ? servedDate.slice(0, 10) : undefined;
      const lastServed = toRawString(row.Last_Served_Timestamp) || toRawString(row.Date_Range_End) || servedDate;
      if (options.dateMin && lastServed && lastServed.slice(0, 10) < options.dateMin) {
        continue;
      }
      if (options.dateMax && servedDateStr && servedDateStr > options.dateMax) {
        continue;
      }

      results.push(normalizeGoogleAd(row, fxService, fxRateType));
      if (results.length >= limit) {
        break;
      }
    }
  }

  return results;
}

export async function parseGoogleCreativesFile(
  filePath: string,
  options: ParseOptions = {}
): Promise<NormalizedAd[]> {
  const stream = fs.createReadStream(filePath);
  return parseGoogleCreativesStream(stream, options);
}
