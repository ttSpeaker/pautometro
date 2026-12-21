import path from 'node:path';
import fs from 'node:fs';
import {
  parseGoogleAdvertisersFile,
  parseGoogleWeeklySpendFile,
} from '../google/csv-ingester.js';
import { FxService } from '../fx/fx-service.js';
import type { FxRateType } from '../fx/types.js';

export interface TopAdvertisersOptions {
  limit?: number;
  rateType?: FxRateType;
}

export async function getTopGoogleArgentinaAdvertisers(options: TopAdvertisersOptions = {}) {
  const limit = options.limit ?? 10;
  const rateType = options.rateType ?? 'oficial';
  const fxService = new FxService();

  const candidateStatsPaths = [
    path.resolve(process.cwd(), 'google-political-ads-transparency-bundle/google-political-ads-advertiser-stats.csv'),
    path.resolve(process.cwd(), '../../google-political-ads-transparency-bundle/google-political-ads-advertiser-stats.csv'),
    path.resolve(process.cwd(), '../google-political-ads-transparency-bundle/google-political-ads-advertiser-stats.csv'),
  ];

  const candidateWeeklyPaths = [
    path.resolve(process.cwd(), 'google-political-ads-transparency-bundle/google-political-ads-advertiser-weekly-spend.csv'),
    path.resolve(process.cwd(), '../../google-political-ads-transparency-bundle/google-political-ads-advertiser-weekly-spend.csv'),
    path.resolve(process.cwd(), '../google-political-ads-transparency-bundle/google-political-ads-advertiser-weekly-spend.csv'),
  ];

  const statsPath = candidateStatsPaths.find((p) => fs.existsSync(p));
  if (!statsPath) {
    throw new Error('Dataset file google-political-ads-advertiser-stats.csv not found');
  }

  const weeklyPath = candidateWeeklyPaths.find((p) => fs.existsSync(p));

  // 1. Calculate historical USD per advertiser from weekly spend if available
  const historicalUsdByAdvertiser = new Map<string, number>();
  if (weeklyPath) {
    const weeklySpends = await parseGoogleWeeklySpendFile(weeklyPath, {
      fxService,
      fxRateType: rateType,
    });
    for (const item of weeklySpends) {
      const current = historicalUsdByAdvertiser.get(item.advertiserId) ?? 0;
      historicalUsdByAdvertiser.set(item.advertiserId, current + item.spendUsdHistorical);
    }
  }

  // 2. Parse advertisers and attach historical USD spend
  const advertisers = await parseGoogleAdvertisersFile(statsPath, {
    regionFilter: 'AR',
  });

  for (const adv of advertisers) {
    const historicalUsd = historicalUsdByAdvertiser.get(adv.id);
    if (historicalUsd !== undefined) {
      adv.spendUsdHistorical = Math.round(historicalUsd * 100) / 100;
    } else {
      // Fallback: estimate using average election exchange rate
      adv.spendUsdHistorical = fxService.convertArsToUsd(adv.spendArs, '2023-10-22', rateType).amountUsd;
    }
  }

  // Sort descending by historical USD spend (desinflacionado)
  const sorted = advertisers.sort((a, b) => (b.spendUsdHistorical ?? 0) - (a.spendUsdHistorical ?? 0));
  return sorted.slice(0, limit);
}

export function formatCurrencyARS(amount: number): string {
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatCurrencyUSD(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(amount);
}

async function main() {
  console.log('='.repeat(95));
  console.log('📊 GOOGLE POLITICAL ADS - TOP 10 ANUNCIANTES EN ARGENTINA (DESINFLACIONADO EN USD HISTÓRICO)');
  console.log('='.repeat(95));

  const startTime = Date.now();
  const top10 = await getTopGoogleArgentinaAdvertisers({ limit: 10, rateType: 'oficial' });
  const elapsed = Date.now() - startTime;

  const tableData = top10.map((adv, index) => ({
    Rank: `#${index + 1}`,
    Anunciante: adv.name.length > 34 ? `${adv.name.slice(0, 31)}...` : adv.name,
    'USD Histórico': formatCurrencyUSD(adv.spendUsdHistorical ?? 0),
    'Gasto ARS Nominal': formatCurrencyARS(adv.spendArs),
    Creativos: adv.totalCreatives,
    ID: adv.platformId,
  }));

  console.table(tableData);
  console.log(`Conversión FX histórica realizada semana a semana con cotización oficial.`);
  console.log(`Procesado en ${elapsed} ms.`);
  console.log('='.repeat(95));
}

// Run directly when called from CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('Error executing sample script:', err);
    process.exit(1);
  });
}
