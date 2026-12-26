import { describe, it, expect } from 'vitest';
import { Readable } from 'node:stream';
import {
  parseGoogleCreativesStream,
  parseGoogleAdvertisersStream,
  isArgentinaAdvertiser,
  normalizeGoogleAdvertiser,
} from './csv-ingester.js';
import type { GoogleAdvertiserStatsRow } from './types.js';

describe('Google CSV Ingester', () => {
  it('correctly identifies Argentina advertisers by region or Spend_ARS', () => {
    const rowWithRegion: GoogleAdvertiserStatsRow = {
      Advertiser_ID: 'AR123',
      Advertiser_Name: 'Test AR',
      Regions: 'AR, CL',
      Spend_ARS: '0',
    };
    expect(isArgentinaAdvertiser(rowWithRegion)).toBe(true);

    const rowWithSpend: GoogleAdvertiserStatsRow = {
      Advertiser_ID: 'AR456',
      Advertiser_Name: 'Test Spend',
      Regions: 'US',
      Spend_ARS: '500000',
    };
    expect(isArgentinaAdvertiser(rowWithSpend)).toBe(true);

    const otherRow: GoogleAdvertiserStatsRow = {
      Advertiser_ID: 'US789',
      Advertiser_Name: 'Test Other',
      Regions: 'US',
      Spend_USD: '1000',
      Spend_ARS: '0',
    };
    expect(isArgentinaAdvertiser(otherRow)).toBe(false);
  });

  it('normalizes Google advertiser row accurately', () => {
    const row: GoogleAdvertiserStatsRow = {
      Advertiser_ID: 'AR09321012294353682433',
      Advertiser_Name: 'LA LIBERTAD AVANZA ORDEN NACIONAL',
      Public_IDs_List: 'CUIT 30-71825129-8, LISTA 135',
      Regions: 'AR',
      Elections: 'National 2023',
      Total_Creatives: '42',
      Spend_ARS: '272790000',
      Spend_USD: '0',
    };

    const normalized = normalizeGoogleAdvertiser(row);
    expect(normalized.id).toBe('google:AR09321012294353682433');
    expect(normalized.platform).toBe('google');
    expect(normalized.platformId).toBe('AR09321012294353682433');
    expect(normalized.name).toBe('LA LIBERTAD AVANZA ORDEN NACIONAL');
    expect(normalized.totalCreatives).toBe(42);
    expect(normalized.spendArs).toBe(272790000);
    expect(normalized.publicIdsList).toEqual(['CUIT 30-71825129-8', 'LISTA 135']);
    expect(normalized.regions).toEqual(['AR']);
  });

  it('parses and filters CSV stream for Argentina', async () => {
    const csvContent = [
      'Advertiser_ID,Advertiser_Name,Public_IDs_List,Regions,Elections,Total_Creatives,Spend_USD,Spend_EUR,Spend_INR,Spend_BGN,Spend_CZK,Spend_DKK,Spend_HUF,Spend_PLN,Spend_RON,Spend_SEK,Spend_GBP,Spend_NZD,Spend_ILS,Spend_AUD,Spend_TWD,Spend_BRL,Spend_ARS,Spend_ZAR,Spend_CLP,Spend_MXN',
      'AR001,Juntos por el Cambio,,AR,,10,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,322410000,0,0,0',
      'US002,US Candidate,,US,,5,1000,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0',
      'AR003,Union por la Patria,,AR,,20,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,500000000,0,0,0',
    ].join('\n');

    const stream = Readable.from([csvContent]);
    const results = await parseGoogleAdvertisersStream(stream, { regionFilter: 'AR' });

    expect(results).toHaveLength(2);
    expect(results[0]?.name).toBe('Juntos por el Cambio');
    expect(results[0]?.spendArs).toBe(322410000);
    expect(results[1]?.name).toBe('Union por la Patria');
  });

  it('keeps an old ad that is still running inside the window', async () => {
    const csv = [
      'Ad_ID,Regions,Advertiser_ID,Advertiser_Name,Date_Range_Start,Date_Range_End,Spend_Range_Min_ARS,Spend_Range_Max_ARS',
      'activo,AR,AR1,Uno,2026-10-01,2026-12-24,1000,2000',
      'terminado,AR,AR1,Uno,2026-10-01,2026-11-01,1000,2000',
    ].join('\n');
    const ads = await parseGoogleCreativesStream(Readable.from([csv]), { regionFilter: 'AR', dateMin: '2026-12-20' });
    expect(ads.map((a) => a.platformAdId)).toEqual(['activo']);
  });
});
