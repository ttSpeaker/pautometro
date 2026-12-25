import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
dotenv.config({ path: path.join(ROOT, '.env') });

import { sql } from 'drizzle-orm';
import { loadEntitiesJson } from '@gastos/shared';
import { getDb } from '../client.js';

const LIMIT = 100;

const ADVERTISERS_PER_BATCH = 10;
const NEUTRAL_SAMPLE = 210;
const STANCES_PER_BATCH = 40;
const MAX_TEXT = 3000;

const IN_DIR = path.join(ROOT, 'gemini/entrada');
/** Fuera de la carpeta que lee la otra IA: con las posturas a la vista no sería una segunda opinión. */
const KEY_FILE = path.join(ROOT, 'data/review/posturas-clave.json');

function writeBatches(prefix: string, records: object[], size: number): void {
  for (const f of fs.readdirSync(IN_DIR)) {
    if (f.startsWith(`${prefix}-`)) fs.rmSync(path.join(IN_DIR, f));
  }
  for (let i = 0; i * size < records.length; i++) {
    const lines = records.slice(i * size, (i + 1) * size).map((r) => JSON.stringify(r));
    fs.writeFileSync(path.join(IN_DIR, `${prefix}-${String(i + 1).padStart(2, '0')}.jsonl`), `${lines.join('\n')}\n`);
  }
}

/** Todos los textos de terceros con postura más una muestra de neutrales, mezclados en orden estable. */
async function exportStances(): Promise<number> {
  const rows = (await getDb().execute(sql`
    WITH classified AS (
      SELECT r.id, a.name, r.title_text, r.body_text, c.entity_id, c.stance, c.unlisted_targets_json,
        c.metadata->>'modelVersion' AS model,
        row_number() OVER (PARTITION BY c.stance = 'neutral' ORDER BY md5(r.id)) AS n
      FROM creative_classifications c
      JOIN raw_ads r ON r.id = c.raw_ad_id
      JOIN advertisers a ON a.id = r.advertiser_id
      WHERE c.classification_source = 'llm'
        AND a.match_source IS DISTINCT FROM 'verified'
        AND r.creative_hash IS NOT NULL
        AND coalesce(r.body_text, '') <> ''
        AND c.metadata->>'modelVersion' LIKE 'anthropic/%'
        AND (c.stance <> 'neutral' OR c.entity_id IS NOT NULL)
    )
    SELECT * FROM classified WHERE stance <> 'neutral' OR n <= ${NEUTRAL_SAMPLE} ORDER BY md5(id || ':orden')
  `)) as unknown as Array<{
    id: string; name: string; title_text: string | null; body_text: string; entity_id: string | null;
    stance: string; unlisted_targets_json: unknown; model: string;
  }>;

  writeBatches(
    'posturas',
    rows.map((r) => ({ id: r.id, anunciante: r.name, titulo: r.title_text, texto: r.body_text.slice(0, MAX_TEXT) })),
    STANCES_PER_BATCH
  );
  fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true });
  fs.writeFileSync(
    KEY_FILE,
    JSON.stringify(rows.map((r) => ({
      id: r.id, entity_id: r.entity_id, stance: r.stance, unlisted: r.unlisted_targets_json, model: r.model,
    })))
  );
  return rows.length;
}

async function main(): Promise<void> {
  const rows = (await getDb().execute(sql`
    WITH spend AS (
      SELECT advertiser_id,
        count(*)::int AS avisos,
        sum(coalesce(spend_range_min_usd_historical, 0))::float8 AS usd_min,
        sum(coalesce(spend_range_max_usd_historical, spend_range_min_usd_historical, 0))::float8 AS usd_max,
        min(first_served)::date::text AS desde,
        max(first_served)::date::text AS hasta
      FROM raw_ads GROUP BY 1
    )
    SELECT a.id, a.platform, a.platform_id, a.name, a.byline, a.entity_id, a.match_source,
      s.avisos, s.usd_min, s.usd_max, s.desde, s.hasta, sum(s.usd_min + s.usd_max) OVER ()::float8 AS total,
      ARRAY(
        SELECT left(r.body_text, 300) FROM raw_ads r
        WHERE r.advertiser_id = a.id AND r.creative_hash IS NOT NULL AND r.body_text IS NOT NULL
        ORDER BY r.spend_range_max_usd_historical DESC NULLS LAST LIMIT 3
      ) AS textos
    FROM spend s JOIN advertisers a ON a.id = s.advertiser_id
    ORDER BY s.usd_min + s.usd_max DESC
    LIMIT ${LIMIT}
  `)) as unknown as Array<{
    id: string; platform: string; platform_id: string; name: string; byline: string | null;
    entity_id: string | null; match_source: string | null; avisos: number; usd_min: number; usd_max: number;
    desde: string; hasta: string; total: number; textos: string[];
  }>;

  fs.mkdirSync(IN_DIR, { recursive: true });
  const records = rows.map((r) => ({
    id: r.id,
    nombre: r.name,
    financiador: r.byline,
    plataforma: r.platform,
    url:
      r.platform === 'google'
        ? `https://adstransparency.google.com/advertiser/${r.platform_id}?region=AR`
        : `https://www.facebook.com/${r.platform_id}`,
    entidad_actual: r.entity_id,
    verificada: r.match_source === 'verified',
    avisos: r.avisos,
    rango_usd: [Math.round(r.usd_min), Math.round(r.usd_max)],
    desde: r.desde,
    hasta: r.hasta,
    textos: r.textos,
  }));
  writeBatches('anunciantes', records, ADVERTISERS_PER_BATCH);
  fs.writeFileSync(
    path.join(IN_DIR, 'entidades.json'),
    `${JSON.stringify(loadEntitiesJson().map((e) => ({ id: e.id, name: e.name, type: e.type, aliases: e.aliases })), null, 1)}\n`
  );
  const stances = await exportStances();

  const share = rows.reduce((acc, r) => acc + r.usd_min + r.usd_max, 0) / (rows[0]?.total || 1);
  const verified = rows.filter((r) => r.match_source === 'verified').length;
  console.log(
    `${rows.length} anunciantes (${Math.round(share * 100)}% del gasto; ${verified} ya verificados) y ${stances} avisos para postura en ${IN_DIR}`
  );
  process.exit(0);
}

main().catch((err: unknown) => {
  console.error('Error al exportar el paquete de revisión:', err);
  process.exit(1);
});
