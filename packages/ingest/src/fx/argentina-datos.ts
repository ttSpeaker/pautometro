import type { HistoricalFxRate } from './types.js';

export interface ArgentinaDatosRecord {
  casa: string;
  compra: number;
  venta: number;
  fecha: string; // YYYY-MM-DD
}

export class ArgentinaDatosProvider {
  private baseUrl: string;
  private fetchFn: typeof fetch;

  constructor(
    baseUrl = 'https://api.argentinadatos.com/v1/cotizaciones/dolares',
    fetchFn?: typeof fetch
  ) {
    this.baseUrl = baseUrl;
    this.fetchFn = fetchFn ?? globalThis.fetch;
  }

  async fetchHistoricalRates(startDate = '2020-01-01'): Promise<HistoricalFxRate[]> {
    const [resOficial, resMep] = await Promise.all([
      this.fetchFn(`${this.baseUrl}/oficial`),
      this.fetchFn(`${this.baseUrl}/bolsa`),
    ]);

    if (!resOficial.ok) {
      throw new Error(`Error fetching ArgentinaDatos oficial rates: HTTP ${resOficial.status}`);
    }

    const dataOficial = (await resOficial.json()) as ArgentinaDatosRecord[];
    const dataMep = resMep.ok ? ((await resMep.json()) as ArgentinaDatosRecord[]) : [];

    const mepByDate = new Map<string, number>();
    for (const record of dataMep) {
      if (record.fecha && record.venta > 0) {
        mepByDate.set(record.fecha, record.venta);
      }
    }

    const rates: HistoricalFxRate[] = [];
    for (const record of dataOficial) {
      if (!record.fecha || record.fecha < startDate || record.venta <= 0) {
        continue;
      }

      rates.push({
        date: record.fecha,
        usdOficial: record.venta,
        usdMep: mepByDate.get(record.fecha),
        source: 'argentinadatos',
      });
    }

    // Sort ascending by date
    return rates.sort((a, b) => a.date.localeCompare(b.date));
  }
}
