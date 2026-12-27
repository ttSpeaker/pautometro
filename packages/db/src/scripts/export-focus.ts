import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
dotenv.config({ path: path.join(ROOT, '.env') });

import { sql } from 'drizzle-orm';
import { loadEntitiesJson } from '@gastos/shared';
import { getDb } from '../client.js';

const LIMIT = Number(process.env['FOCUS_LIMIT'] ?? 2000);
const PER_BATCH = 40;
const MAX_TEXT = 3000;
const IN_DIR = path.join(ROOT, 'gemini/entrada');
/** Con `--append` conserva los lotes existentes y agrega a continuación los textos que no están en ninguno. */
const APPEND = process.argv.includes('--append');
const isBatch = (file: string): boolean => /^enfoque-\d+\.jsonl$/.test(file);

interface FocusRow {
  id: string;
  name: string;
  title_text: string | null;
  body_text: string | null;
  usd: number;
  entity_ids: string[];
  has_focus: boolean;
}

/** Textos de terceros que nombran a un actor sin tomar postura, de mayor a menor gasto. */
async function main(): Promise<void> {
  const rows = (await getDb().execute(sql`
    WITH texts AS (
      SELECT r.id, a.name, r.title_text, r.body_text, c.metadata->'targets' AS targets,
        sum((coalesce(r.spend_range_min_usd_historical, 0)
          + coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0)) / 2)
          OVER (PARTITION BY r.advertiser_id, r.creative_hash)::float8 AS usd,
        row_number() OVER (
          PARTITION BY r.advertiser_id, r.creative_hash
          ORDER BY r.spend_range_max_usd_historical DESC NULLS LAST, r.id
        ) AS n
      FROM raw_ads r
      JOIN advertisers a ON a.id = r.advertiser_id
      JOIN creative_classifications c ON c.raw_ad_id = r.id
      WHERE r.platform = 'meta'
        AND r.creative_hash IS NOT NULL
        AND a.match_source IS DISTINCT FROM 'verified'
        AND jsonb_typeof(c.metadata->'targets') = 'array'
        AND coalesce(r.body_text, '') NOT ILIKE '%account or page we later disabled%'
        AND coalesce(r.body_text, '') NOT ILIKE '%follow our advertising standards%'
    )
    SELECT id, name, title_text, body_text, usd,
      ARRAY(SELECT DISTINCT t->>'entity_id' FROM jsonb_array_elements(targets) t
        WHERE t->>'stance' = 'neutral' AND t->>'entity_id' IS NOT NULL ORDER BY 1) AS entity_ids,
      EXISTS (SELECT 1 FROM jsonb_array_elements(targets) t WHERE t->'focus' IS NOT NULL) AS has_focus
    FROM texts WHERE n = 1 ORDER BY usd DESC, id
  `)) as unknown as FocusRow[];

  const names = new Map(loadEntitiesJson().map((e) => [e.id, e.name]));
  const batches = fs.readdirSync(IN_DIR).filter(isBatch);
  const exported = new Set(
    (APPEND ? batches : []).flatMap((f) =>
      fs
        .readFileSync(path.join(IN_DIR, f), 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => (JSON.parse(l) as { id: string }).id)
    )
  );
  const offset = APPEND ? Math.max(0, ...batches.map((f) => Number(f.match(/\d+/)?.[0]))) : 0;
  const candidates = rows
    .map((r) => ({ ...r, entity_ids: r.entity_ids.filter((id) => names.has(id)) }))
    .filter((r) => r.entity_ids.length > 0 && !(APPEND && (r.has_focus || exported.has(r.id))));
  const selected = candidates.slice(0, LIMIT);

  if (!APPEND) for (const f of batches) fs.rmSync(path.join(IN_DIR, f));
  for (let i = 0; i * PER_BATCH < selected.length; i++) {
    const lines = selected.slice(i * PER_BATCH, (i + 1) * PER_BATCH).map((r) =>
      JSON.stringify({
        id: r.id,
        anunciante: r.name,
        titulo: r.title_text,
        texto: (r.body_text ?? '').slice(0, MAX_TEXT),
        actores: r.entity_ids.map((id) => ({ entity_id: id, nombre: names.get(id) })),
      })
    );
    fs.writeFileSync(path.join(IN_DIR, `enfoque-${String(offset + i + 1).padStart(2, '0')}.jsonl`), `${lines.join('\n')}\n`);
  }

  const total = (list: Array<{ usd: number }>) => Math.round(list.reduce((acc, r) => acc + r.usd, 0));
  console.log(`Con mención neutral: ${candidates.length} textos (USD ${total(candidates)})`);
  console.log(`Exportados: ${selected.length} (USD ${total(selected)}), desde USD ${Math.round(selected.at(-1)?.usd ?? 0)} por texto`);
  process.exit(0);
}

main().catch((err: unknown) => {
  console.error('Error al exportar los textos con mención neutral:', err);
  process.exit(1);
});
