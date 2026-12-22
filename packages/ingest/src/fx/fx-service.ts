import { sql } from 'drizzle-orm';
import { getDb } from '@gastos/db/client';
import { fxRates } from '@gastos/db/schema';
import type { FxConversionResult, FxRateType, HistoricalFxRate } from './types.js';
import { ArgentinaDatosProvider } from './argentina-datos.js';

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

export interface FxOptions {
  logFallback?: boolean;
  context?: string;
}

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

  getRatesCount(): number {
    return this.ratesByDate.size;
  }

  normalizeDateString(date: string | Date): string {
    if (date instanceof Date) {
      return date.toISOString().slice(0, 10);
    }
    return String(date).slice(0, 10);
  }

  getRate(
    dateInput: string | Date,
    type: FxRateType = 'oficial',
    options: FxOptions = {}
  ): { rate: number; matchedDate: string; isFallback: boolean } {
    const targetDate = this.normalizeDateString(dateInput);

    // 1. Direct match
    const direct = this.ratesByDate.get(targetDate);
    if (direct) {
      const val = type === 'mep' ? (direct.usdMep ?? direct.usdOficial) : direct.usdOficial;
      return { rate: val, matchedDate: direct.date, isFallback: false };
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

    if (options.logFallback) {
      console.warn(
        `[FX Fallback] ${options.context ? `[${options.context}] ` : ''}Fecha ${targetDate} sin cotización exacta. Usando cotización hábil anterior del ${matched.date}: ${rate} ARS/USD (${type}).`
      );
    }

    return { rate, matchedDate: matched.date, isFallback: true };
  }

  convertArsToUsd(
    amountArs: number,
    dateInput: string | Date,
    type: FxRateType = 'oficial',
    options: FxOptions = {}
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

    const { rate, matchedDate } = this.getRate(dateInput, type, options);
    const amountUsd = Math.round((amountArs / rate) * 100) / 100;

    return {
      amountArs,
      amountUsd,
      rateUsed: rate,
      rateDate: matchedDate,
      rateType: type,
    };
  }

  async loadFromDatabase(): Promise<number> {
    try {
      const db = getDb();
      const rows = await db.select().from(fxRates);
      if (rows.length > 0) {
        const loaded: HistoricalFxRate[] = rows.map((r) => ({
          date: r.rateDate,
          usdOficial: parseFloat(r.usdOficial),
          usdMep: r.usdMep ? parseFloat(r.usdMep) : undefined,
          source: r.source,
        }));
        this.addRates(loaded);
        return loaded.length;
      }
    } catch {
      // Ignore database read error if not initialized
    }
    return 0;
  }

  async syncToDatabase(options: { forceFetch?: boolean } = {}): Promise<number> {
    const db = getDb();

    // If needed or requested, fetch full series from ArgentinaDatos
    if (options.forceFetch || this.ratesByDate.size <= BASELINE_HISTORICAL_RATES.length) {
      try {
        const provider = new ArgentinaDatosProvider();
        const fetched = await provider.fetchHistoricalRates('2020-01-01');
        this.addRates(fetched);
      } catch (err) {
        console.warn('No se pudo conectar a ArgentinaDatos en vivo, usando cotizaciones existentes:', err);
      }
    }

    const allRates = Array.from(this.ratesByDate.values());
    const batchSize = 100;
    let totalCount = 0;

    for (let i = 0; i < allRates.length; i += batchSize) {
      const chunk = allRates.slice(i, i + batchSize);
      await db
        .insert(fxRates)
        .values(
          chunk.map((rate) => ({
            rateDate: rate.date,
            currency: 'ARS',
            usdOficial: rate.usdOficial.toFixed(4),
            usdMep: rate.usdMep !== undefined ? rate.usdMep.toFixed(4) : null,
            source: rate.source,
          }))
        )
        .onConflictDoUpdate({
          target: fxRates.rateDate,
          set: {
            usdOficial: sql`excluded.usd_oficial`,
            usdMep: sql`excluded.usd_mep`,
            source: sql`excluded.source`,
          },
        });
      totalCount += chunk.length;
    }

    return totalCount;
  }
}
