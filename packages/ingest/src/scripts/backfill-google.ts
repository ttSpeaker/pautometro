import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';

// Load .env
const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(process.cwd(), '../.env'),
];
for (const cand of envCandidates) {
  if (fs.existsSync(cand)) {
    dotenv.config({ path: cand, override: true });
    break;
  }
}

import { runGoogleIngestion } from './ingest-google.js';

export function parseCliDateArgs(args: string[]): { from?: string | undefined; to?: string | undefined } {
  let from: string | undefined = process.env['GOOGLE_DATE_MIN'];
  let to: string | undefined = process.env['GOOGLE_DATE_MAX'];

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--from' && args[i + 1]) {
      from = args[i + 1];
    } else if (args[i] === '--to' && args[i + 1]) {
      to = args[i + 1];
    }
  }

  return { from, to };
}

async function main() {
  const dates = parseCliDateArgs(process.argv.slice(2));
  const skipExisting = process.env['BACKFILL_SKIP_EXISTING'] === 'true';

  console.log('='.repeat(80));
  console.log('🚀 BACKFILL HISTÓRICO COMPLETO - GOOGLE POLITICAL ADS (ARGENTINA)');
  if (dates.from || dates.to) {
    console.log(`- Rango de entrega: ${dates.from ?? 'inicio'} -> ${dates.to ?? 'actualidad'}`);
  }
  console.log(`- Modo skip_existing: ${skipExisting}`);
  console.log('Inserción en raw_ads en chunks de 500 filas con ON CONFLICT');
  console.log('='.repeat(80));

  const start = Date.now();
  const res = await runGoogleIngestion({
    creativesLimit: null,
    batchSize: 2000,
    recalculateAdvertisers: true,
    dateMin: dates.from,
    dateMax: dates.to,
    skipExisting,
  });
  const elapsed = Date.now() - start;

  console.log('='.repeat(80));
  console.log(`✅ Backfill histórico de Google finalizado en ${(elapsed / 1000).toFixed(1)} s:`);
  console.log(`- Tasas FX sincronizadas: ${res.fxCount}`);
  console.log(`- Anunciantes procesados: ${res.advertisersCount}`);
  console.log(`- Anuncios históricos persistidos en raw_ads: ${res.adsCount}`);
  console.log('='.repeat(80));
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error('❌ Error en ingest:google:backfill:', err);
    process.exit(1);
  });
}
