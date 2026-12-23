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

import { runMetaIngestion } from './ingest-meta.js';
import type { MetaAdsClient } from '../meta/client.js';

export interface BackfillMetaOptions {
  from?: string | undefined;
  to?: string | undefined;
  skipExisting?: boolean | undefined;
  maxPagesPerQuery?: number | undefined;
  client?: MetaAdsClient | undefined;
}

export function parseCliDateArgs(args: string[]): { from?: string | undefined; to?: string | undefined } {
  let from: string | undefined = process.env['META_DATE_MIN'];
  let to: string | undefined = process.env['META_DATE_MAX'];

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--from' && args[i + 1]) {
      from = args[i + 1];
    } else if (args[i] === '--to' && args[i + 1]) {
      to = args[i + 1];
    }
  }

  return { from, to };
}

export async function runMetaBackfill(options: BackfillMetaOptions = {}): Promise<{
  adsCollected: number;
  advertisersSaved: number;
  adsSaved: number;
}> {
  const skipExisting = options.skipExisting ?? (process.env['BACKFILL_SKIP_EXISTING'] === 'true');

  return runMetaIngestion({
    limit: null, // Full backfill without artificial ad count cap
    dateMin: options.from,
    dateMax: options.to,
    skipExisting,
    maxPagesPerQuery: options.maxPagesPerQuery ?? 1000,
    client: options.client,
  });
}

async function main() {
  const dates = parseCliDateArgs(process.argv.slice(2));
  const res = await runMetaBackfill({
    from: dates.from,
    to: dates.to,
  });

  console.log('='.repeat(80));
  console.log(`✅ BACKFILL DE META COMPLETADO:`);
  console.log(`- Anuncios recopilados: ${res.adsCollected}`);
  console.log(`- Anunciantes guardados/actualizados: ${res.advertisersSaved}`);
  console.log(`- Anuncios persistidos en raw_ads: ${res.adsSaved}`);
  console.log('='.repeat(80));
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error('❌ Error en ingest:meta:backfill:', err);
    process.exit(1);
  });
}
