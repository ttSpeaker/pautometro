export type FxRateType = 'oficial' | 'mep';

export interface HistoricalFxRate {
  date: string; // YYYY-MM-DD
  usdOficial: number;
  usdMep?: number | undefined;
  source: string;
}

export interface FxConversionResult {
  amountArs: number;
  amountUsd: number;
  rateUsed: number;
  rateDate: string;
  rateType: FxRateType;
}

export interface FxProviderInterface {
  fetchRateForDate(date: string): Promise<HistoricalFxRate | null>;
  fetchHistoricalRates?(from: string, to: string): Promise<HistoricalFxRate[]>;
}
