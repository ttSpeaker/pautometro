import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
dotenv.config({ path: path.join(ROOT, '.env') });

import { sql } from 'drizzle-orm';
import { getDb } from '../client.js';

const LIMIT = Number(process.env['ACCOUNTS_LIMIT'] ?? 200);
const PER_BATCH = 10;
const IN_DIR = path.join(ROOT, 'gemini/entrada');
const OUT_DIR = path.join(ROOT, 'gemini/respuestas');

/** Cuentas que la tarea 1 ya identificó con una fuente. */
function alreadyIdentified(): Set<string> {
  const ids = new Set<string>();
  for (const f of fs.readdirSync(OUT_DIR).filter((name) => name.startsWith('anunciantes-'))) {
    for (const line of fs.readFileSync(path.join(OUT_DIR, f), 'utf8').split('\n').filter((l) => l.trim())) {
      const answer = JSON.parse(line) as { id: string; fuente_url: string | null };
      if (answer.fuente_url) ids.add(answer.id);
    }
  }
  return ids;
}

/** Mayores cuentas de Meta cuyo financiador declarado es su propio nombre y que no están verificadas. */
async function main(): Promise<void> {
  const name = (column: string) =>
    sql.raw(`regexp_replace(translate(lower(coalesce(${column}, '')), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]', '', 'g')`);
  const rows = (await getDb().execute(sql`
    WITH own AS (
      SELECT a.id, a.platform_id, a.name, count(*)::int AS avisos,
        sum(coalesce(r.spend_range_min_usd_historical, 0))::float8 AS usd_min,
        sum(coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0))::float8 AS usd_max
      FROM raw_ads r JOIN advertisers a ON a.id = r.advertiser_id
      WHERE r.platform = 'meta'
        AND a.match_source IS DISTINCT FROM 'verified'
        AND coalesce(r.raw_payload->>'currency', 'ARS') = 'ARS'
        AND ${name("r.raw_payload->>'bylines'")} = ${name('a.name')}
      GROUP BY 1, 2, 3
      ORDER BY sum(coalesce(r.spend_range_min_usd_historical, 0)
        + coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0)) DESC
      LIMIT ${LIMIT}
    )
    SELECT own.*, ARRAY(
      SELECT left(t.body_text, 300) FROM (
        SELECT DISTINCT ON (r.creative_hash) r.body_text, r.spend_range_max_usd_historical AS usd
        FROM raw_ads r WHERE r.advertiser_id = own.id AND r.creative_hash IS NOT NULL AND r.body_text IS NOT NULL
        ORDER BY r.creative_hash, r.spend_range_max_usd_historical DESC NULLS LAST
      ) t ORDER BY t.usd DESC NULLS LAST LIMIT 4
    ) AS textos
    FROM own ORDER BY usd_min + usd_max DESC
  `)) as unknown as Array<{
    id: string; platform_id: string; name: string; avisos: number; usd_min: number; usd_max: number; textos: string[];
  }>;

  const known = alreadyIdentified();
  const pending = rows.filter((r) => !known.has(r.id));
  for (const f of fs.readdirSync(IN_DIR)) {
    if (f.startsWith('cuentas-')) fs.rmSync(path.join(IN_DIR, f));
  }
  for (let i = 0; i * PER_BATCH < pending.length; i++) {
    const lines = pending.slice(i * PER_BATCH, (i + 1) * PER_BATCH).map((r) =>
      JSON.stringify({
        id: r.id,
        nombre: r.name,
        url: `https://www.facebook.com/${r.platform_id}`,
        avisos: r.avisos,
        rango_usd: [Math.round(r.usd_min), Math.round(r.usd_max)],
        textos: r.textos,
      })
    );
    fs.writeFileSync(path.join(IN_DIR, `cuentas-${String(i + 1).padStart(2, '0')}.jsonl`), `${lines.join('\n')}\n`);
  }
  console.log(`${rows.length} cuentas; ${rows.length - pending.length} ya identificadas con fuente; ${pending.length} exportadas`);
  process.exit(0);
}

main().catch((err: unknown) => {
  console.error('Error al exportar las cuentas:', err);
  process.exit(1);
});
