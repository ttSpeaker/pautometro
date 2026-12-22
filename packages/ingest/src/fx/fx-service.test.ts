import { describe, it, expect, vi } from 'vitest';
import { FxService } from './fx-service.js';
import { DolarApiProvider } from './dolar-api.js';
import type { HistoricalFxRate } from './types.js';

describe('FxService Historical Conversions', () => {
  const customRates: HistoricalFxRate[] = [
    { date: '2023-08-11', usdOficial: 298.0, usdMep: 615.0, source: 'test' },
    { date: '2023-10-20', usdOficial: 365.0, usdMep: 890.0, source: 'test' },
    { date: '2023-12-15', usdOficial: 820.0, usdMep: 1010.0, source: 'test' },
  ];

  it('converts ARS to USD using exact date official rate', () => {
    const fx = new FxService(customRates);
    const result = fx.convertArsToUsd(365000, '2023-10-20', 'oficial');

    expect(result.amountUsd).toBe(1000);
    expect(result.rateUsed).toBe(365);
    expect(result.rateDate).toBe('2023-10-20');
    expect(result.rateType).toBe('oficial');
  });

  it('converts ARS to USD using exact date MEP rate', () => {
    const fx = new FxService(customRates);
    const result = fx.convertArsToUsd(890000, '2023-10-20', 'mep');

    expect(result.amountUsd).toBe(1000);
    expect(result.rateUsed).toBe(890);
    expect(result.rateType).toBe('mep');
  });

  it('falls back to previous trading day when date is a weekend or holiday', () => {
    const fx = new FxService(customRates);
    // Sunday 2023-10-22 should match Friday 2023-10-20
    const result = fx.convertArsToUsd(730000, '2023-10-22', 'oficial');

    expect(result.amountUsd).toBe(2000);
    expect(result.rateUsed).toBe(365);
    expect(result.rateDate).toBe('2023-10-20');
  });

  it('returns 0 for negative or zero amounts', () => {
    const fx = new FxService(customRates);
    const result = fx.convertArsToUsd(0, '2023-10-20');
    expect(result.amountUsd).toBe(0);
    expect(result.amountArs).toBe(0);
  });

  it('fetches current rates from DolarAPI via provider', async () => {
    const mockFetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('bolsa')) {
        return Promise.resolve(
          new Response(JSON.stringify({ venta: 1150.5, fechaActualizacion: '2026-10-20T15:00:00Z' }), { status: 200 })
        );
      }
      return Promise.resolve(
        new Response(JSON.stringify({ venta: 1050.0, fechaActualizacion: '2026-10-20T15:00:00Z' }), { status: 200 })
      );
    });

    const provider = new DolarApiProvider('https://api.test', mockFetch);
    const rates = await provider.fetchCurrentRates();

    expect(rates).not.toBeNull();
    expect(rates?.usdOficial).toBe(1050.0);
    expect(rates?.usdMep).toBe(1150.5);
    expect(rates?.date).toBe('2026-10-20');
  });

  it('fetches historical rates from ArgentinaDatos via provider', async () => {
    const mockFetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('bolsa')) {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              { casa: 'bolsa', compra: 880, venta: 890, fecha: '2023-10-20' },
              { casa: 'bolsa', compra: 1000, venta: 1010, fecha: '2023-12-15' },
            ]),
            { status: 200 }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify([
            { casa: 'oficial', compra: 350, venta: 365, fecha: '2023-10-20' },
            { casa: 'oficial', compra: 800, venta: 820, fecha: '2023-12-15' },
          ]),
          { status: 200 }
        )
      );
    });

    const { ArgentinaDatosProvider } = await import('./argentina-datos.js');
    const provider = new ArgentinaDatosProvider('https://api.test', mockFetch);
    const rates = await provider.fetchHistoricalRates('2020-01-01');

    expect(rates.length).toBe(2);
    expect(rates[0]?.usdOficial).toBe(365);
    expect(rates[0]?.usdMep).toBe(890);
    expect(rates[0]?.date).toBe('2023-10-20');
  });
});
