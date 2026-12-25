import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
dotenv.config({ path: path.join(ROOT, '.env') });

import { sql } from 'drizzle-orm';
import { loadEntitiesJson } from '@gastos/shared';
import { getDb } from '../client.js';
import { buildMentionFilter } from './political-mentions.js';

const LIMIT = Number(process.env['PENDING_LIMIT'] ?? 2000);
const PER_BATCH = 40;
const MAX_TEXT = 3000;
const IN_DIR = path.join(ROOT, 'gemini/entrada');

/** Textos de terceros todavía sin clasificar que nombran a algún actor político, de mayor a menor gasto. */
async function main(): Promise<void> {
  const rows = (await getDb().execute(sql`
    WITH texts AS (
      SELECT r.id, a.name, r.title_text, r.body_text,
        sum((coalesce(r.spend_range_min_usd_historical, 0)
          + coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0)) / 2)
          OVER (PARTITION BY r.advertiser_id, r.creative_hash)::float8 AS usd,
        bool_or(c.id IS NOT NULL) OVER (PARTITION BY r.advertiser_id, r.creative_hash) AS done,
        row_number() OVER (
          PARTITION BY r.advertiser_id, r.creative_hash
          ORDER BY r.spend_range_max_usd_historical DESC NULLS LAST, r.id
        ) AS n
      FROM raw_ads r
      JOIN advertisers a ON a.id = r.advertiser_id
      LEFT JOIN creative_classifications c ON c.raw_ad_id = r.id
      WHERE r.platform = 'meta'
        AND r.creative_hash IS NOT NULL
        AND a.match_source IS DISTINCT FROM 'verified'
        AND length(coalesce(r.title_text, '') || coalesce(r.body_text, '')) >= 20
        AND coalesce(r.body_text, '') NOT ILIKE '%account or page we later disabled%'
        AND coalesce(r.body_text, '') NOT ILIKE '%follow our advertising standards%'
    )
    SELECT id, name, title_text, body_text, usd FROM texts WHERE n = 1 AND NOT done ORDER BY usd DESC, id
  `)) as unknown as Array<{ id: string; name: string; title_text: string | null; body_text: string | null; usd: number }>;

  const entities = loadEntitiesJson();
  const mentionsPolitics = buildMentionFilter(entities.flatMap((e) => [e.name, ...e.aliases]));
  const relevant = rows.filter((r) => mentionsPolitics(`${r.title_text ?? ''} ${r.body_text ?? ''}`));
  const selected = relevant.slice(0, LIMIT);

  for (const f of fs.readdirSync(IN_DIR)) {
    if (f.startsWith('pendientes-')) fs.rmSync(path.join(IN_DIR, f));
  }
  for (let i = 0; i * PER_BATCH < selected.length; i++) {
    const lines = selected.slice(i * PER_BATCH, (i + 1) * PER_BATCH).map((r) =>
      JSON.stringify({ id: r.id, anunciante: r.name, titulo: r.title_text, texto: (r.body_text ?? '').slice(0, MAX_TEXT) })
    );
    fs.writeFileSync(path.join(IN_DIR, `pendientes-${String(i + 1).padStart(2, '0')}.jsonl`), `${lines.join('\n')}\n`);
  }
  fs.writeFileSync(
    path.join(IN_DIR, 'entidades.json'),
    `${JSON.stringify(entities.map((e) => ({ id: e.id, name: e.name, type: e.type, aliases: e.aliases })), null, 1)}\n`
  );

  const total = (list: Array<{ usd: number }>) => Math.round(list.reduce((acc, r) => acc + r.usd, 0));
  console.log(`Pendientes: ${rows.length} textos (USD ${total(rows)}); con mención política: ${relevant.length} (USD ${total(relevant)})`);
  console.log(`Exportados: ${selected.length} (USD ${total(selected)}), desde USD ${Math.round(selected.at(-1)?.usd ?? 0)} por texto`);
  process.exit(0);
}

main().catch((err: unknown) => {
  console.error('Error al exportar los textos pendientes:', err);
  process.exit(1);
});
