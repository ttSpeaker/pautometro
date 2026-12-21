import type { FxConversionResult, FxRateType, HistoricalFxRate } from './types.js';

// Cotizaciones de referencia mensuales clave (Argentina 2021 - 2026) para fallback offline
export const BASELINE_HISTORICAL_RATES: HistoricalFxRate[] = [
  { date: '2021-01-01', usdOficial: 90.0, usdMep: 145.0, source: 'baseline' },
  { date: '2021-07-01', usdOficial: 101.0, usdMep: 165.0, source: 'baseline' },
  { date: '2021-11-14', usdOficial: 106.0, usdMep: 198.0, source: 'baseline' }, // Legislativas 2021
  { date: '2022-01-01', usdOficial: 108.0, usdMep: 205.0, source: 'baseline' },
  { date: '2022-07-01', usdOficial: 131.0, usdMep: 270.0, source: 'baseline' },
  { date: '2023-01-01', usdOficial: 185.0, usdMep: 335.0, source: 'baseline' },
  { date: '2023-08-13', usdOficial: 298.0, usdMep: 620.0, source: 'baseline' }, // PASO 2023
  { date: '2023-10-22', usdOficial: 365.0, usdMep: 890.0, source: 'baseline' }, // Generales 2023
  { date: '2023-11-19', usdOficial: 369.0, usdMep: 875.0, source: 'baseline' }, // Balotaje 2023
  { date: '2023-12-13', usdOficial: 820.0, usdMep: 1010.0, source: 'baseline' }, // Devaluación dic 2023
  { date: '2024-01-01', usdOficial: 830.0, usdMep: 990.0, source: 'baseline' },
  { date: '2024-06-01', usdOficial: 915.0, usdMep: 1250.0, source: 'baseline' },
  { date: '2024-12-01', usdOficial: 1030.0, usdMep: 1120.0, source: 'baseline' },
  { date: '2025-01-01', usdOficial: 1050.0, usdMep: 1150.0, source: 'baseline' },
  { date: '2026-01-01', usdOficial: 1200.0, usdMep: 1300.0, source: 'baseline' },
];

export class FxService {
  private ratesByDate: Map<string, HistoricalFxRate> = new Map();
  private sortedDates: string[] = [];

  constructor(initialRates: HistoricalFxRate[] = BASELINE_HISTORICAL_RATES) {
    this.addRates(initialRates);
  }

  addRates(rates: HistoricalFxRate[]): void {
    for (const rate of rates) {
      this.ratesByDate.set(rate.date, rate);
    }
    this.sortedDates = Array.from(this.ratesByDate.keys()).sort();
  }

  normalizeDateString(date: string | Date): string {
    if (date instanceof Date) {
      return date.toISOString().slice(0, 10);
    }
    // Handles ISO strings or YYYY-MM-DD
    return date.slice(0, 10);
  }

  getRate(dateInput: string | Date, type: FxRateType = 'oficial'): { rate: number; matchedDate: string } {
    const targetDate = this.normalizeDateString(dateInput);

    // 1. Direct match
    const direct = this.ratesByDate.get(targetDate);
    if (direct) {
      const val = type === 'mep' ? (direct.usdMep ?? direct.usdOficial) : direct.usdOficial;
      return { rate: val, matchedDate: direct.date };
    }

    if (this.sortedDates.length === 0) {
      throw new Error('No FX rates available in FxService');
    }

    // 2. Binary search / scan for nearest prior date
    let priorDate = this.sortedDates[0]!;
    for (const d of this.sortedDates) {
      if (d <= targetDate) {
        priorDate = d;
      } else {
        break;
      }
    }

    const matched = this.ratesByDate.get(priorDate)!;
    const rate = type === 'mep' ? (matched.usdMep ?? matched.usdOficial) : matched.usdOficial;
    return { rate, matchedDate: matched.date };
  }

  convertArsToUsd(
    amountArs: number,
    dateInput: string | Date,
    type: FxRateType = 'oficial'
  ): FxConversionResult {
    if (amountArs <= 0 || isNaN(amountArs)) {
      const targetDate = this.normalizeDateString(dateInput);
      return {
        amountArs: 0,
        amountUsd: 0,
        rateUsed: 1,
        rateDate: targetDate,
        rateType: type,
      };
    }

    const { rate, matchedDate } = this.getRate(dateInput, type);
    const amountUsd = Math.round((amountArs / rate) * 100) / 100;

    return {
      amountArs,
      amountUsd,
      rateUsed: rate,
      rateDate: matchedDate,
      rateType: type,
    };
  }
}
