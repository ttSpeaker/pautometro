import type { FxProviderInterface, HistoricalFxRate } from './types.js';

export interface DolarApiResponse {
  moneda: string;
  casa: string;
  nombre: string;
  compra: number;
  venta: number;
  fechaActualizacion: string;
}

export class DolarApiProvider implements FxProviderInterface {
  private baseUrl: string;
  private fetchFn: typeof fetch;

  constructor(baseUrl = 'https://dolarapi.com/v1', fetchFn?: typeof fetch) {
    this.baseUrl = baseUrl;
    this.fetchFn = fetchFn ?? globalThis.fetch;
  }

  async fetchCurrentRates(): Promise<HistoricalFxRate | null> {
    try {
      const [resOficial, resMep] = await Promise.all([
        this.fetchFn(`${this.baseUrl}/dolares/oficial`),
        this.fetchFn(`${this.baseUrl}/dolares/bolsa`), // Dólar MEP
      ]);

      if (!resOficial.ok) {
        return null;
      }

      const dataOficial = (await resOficial.json()) as DolarApiResponse;
      const dataMep = resMep.ok ? ((await resMep.json()) as DolarApiResponse) : null;

      const date = dataOficial.fechaActualizacion
        ? dataOficial.fechaActualizacion.slice(0, 10)
        : new Date().toISOString().slice(0, 10);

      return {
        date,
        usdOficial: dataOficial.venta,
        usdMep: dataMep?.venta,
        source: 'dolarapi',
      };
    } catch {
      return null;
    }
  }

  async fetchRateForDate(date: string): Promise<HistoricalFxRate | null> {
    // Para la fecha actual
    const today = new Date().toISOString().slice(0, 10);
    if (date === today) {
      return this.fetchCurrentRates();
    }
    // DolarAPI no provee serie histórica directa ilimitada por query param en su tier público estándar;
    // se complementa con la serie histórica precargada en FxService
    return null;
  }
}
