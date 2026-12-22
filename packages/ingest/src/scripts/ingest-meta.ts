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

import { runMetaSampleIngestion } from './sample-meta.js';

async function main() {
  const token = process.env['META_ACCESS_TOKEN'];
  if (!token) {
    console.log('⚠️ META_ACCESS_TOKEN no está configurado. Omitiendo paso de ingesta de Meta.');
    process.exit(0);
  }

  const limit = parseInt(process.env['META_INGEST_LIMIT'] || '300', 10);
  console.log(`🚀 Iniciando ingesta de producción de Meta Ad Library (límite: ${limit} anuncios)...`);

  const result = await runMetaSampleIngestion({ limit });

  console.log('='.repeat(80));
  console.log(`✅ INGESTA DE META (PRODUCCIÓN) COMPLETADA:`);
  console.log(`- Anuncios procesados: ${result.adsProcessed}`);
  console.log(`- Anunciantes actualizados: ${result.advertisersSaved}`);
  console.log(`- Anuncios persistidos en raw_ads: ${result.adsSaved}`);
  console.log('='.repeat(80));

  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error('❌ Error en ingest:meta:', err);
    process.exit(1);
  });
}
