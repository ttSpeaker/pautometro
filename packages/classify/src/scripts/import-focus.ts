import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
dotenv.config({ path: path.join(ROOT, '.env') });

import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { getDb } from '@gastos/db/client';
import { isLiteralQuote } from '../llm/evidence-guard.js';
import { propagateClassifications, sanitizeJsonValue } from './classify-ads.js';

const focusSchema = z.enum(['favorable', 'desfavorable', 'otro']);
type Focus = z.infer<typeof focusSchema>;

const inputSchema = z.object({
  id: z.string(),
  titulo: z.string().nullable(),
  texto: z.string(),
  actores: z.array(z.object({ entity_id: z.string() })),
});
const answerSchema = z.object({
  id: z.string(),
  actores: z.array(z.object({ entity_id: z.string(), enfoque: focusSchema, cita: z.string() })).nullable(),
});

const PUBLISHED = { favorable: 'favourable', desfavorable: 'unfavourable', otro: 'other' } as const;

/** Se acepta el enfoque principal si al menos un modelo de control, leyendo por separado, coincide. */
export function agreedBy(main: Focus, controls: Array<[model: string, focus: Focus | undefined]>): string[] {
  return controls.filter(([, focus]) => focus === main).map(([model]) => model);
}

const readLines = (file: string): unknown[] =>
  fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l): unknown => JSON.parse(l));

function readFocus(dir: string): Map<string, { focus: Focus; quote: string }> {
  const out = new Map<string, { focus: Focus; quote: string }>();
  for (const file of fs.readdirSync(dir).filter((f) => /^enfoque-\d+\.jsonl$/.test(f))) {
    for (const line of readLines(path.join(dir, file))) {
      const answer = answerSchema.parse(line);
      for (const a of answer.actores ?? []) out.set(`${answer.id}|${a.entity_id}`, { focus: a.enfoque, quote: a.cita });
    }
  }
  return out;
}

/** Uso: import:focus --model "..." --control carpeta=modelo [--control ...] [--write] */
async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const valuesOf = (flag: string) => args.flatMap((a, i) => (a === flag && args[i + 1] ? [args[i + 1]!] : []));
  const model = valuesOf('--model')[0];
  const controls = valuesOf('--control').map((c) => {
    const [dir = '', name = ''] = c.split('=');
    return { name, answers: readFocus(path.join(ROOT, 'modelos/resultados', dir)) };
  });
  if (!model || controls.length === 0) throw new Error('Faltan --model y al menos un --control carpeta=modelo');

  const answers = readFocus(path.join(ROOT, 'gemini/respuestas'));
  const inDir = path.join(ROOT, 'gemini/entrada');
  const accepted: Array<{ id: string; entity_id: string; focus: object }> = [];
  const review: object[] = [];
  let badQuotes = 0;
  for (const file of fs.readdirSync(inDir).filter((f) => /^enfoque-\d+\.jsonl$/.test(f)).sort()) {
    for (const line of readLines(path.join(inDir, file))) {
      const ad = inputSchema.parse(line);
      for (const { entity_id } of ad.actores) {
        const key = `${ad.id}|${entity_id}`;
        const answer = answers.get(key);
        if (!answer) continue;
        if (!isLiteralQuote(answer.quote, `${ad.titulo ?? ''} ${ad.texto}`)) {
          badQuotes++;
          continue;
        }
        const votes = controls.map((c): [string, Focus | undefined] => [c.name, c.answers.get(key)?.focus]);
        const agreed = agreedBy(answer.focus, votes);
        if (agreed.length === 0) {
          review.push({ ...ad, actor: entity_id, principal: answer, controles: Object.fromEntries(votes) });
          continue;
        }
        accepted.push({
          id: ad.id,
          entity_id,
          focus: { value: PUBLISHED[answer.focus], evidence: answer.quote, modelVersion: model, agreedBy: agreed },
        });
      }
    }
  }

  const reviewFile = path.join(ROOT, 'data/review/enfoque-a-revisar.json');
  fs.mkdirSync(path.dirname(reviewFile), { recursive: true });
  fs.writeFileSync(reviewFile, JSON.stringify(review, null, 1));
  console.log(`${accepted.length} aceptados, ${review.length} sin acuerdo (${reviewFile}), ${badQuotes} con cita no textual`);
  if (!args.includes('--write')) {
    console.log('Simulación: no se escribió nada. Para guardar: --write');
    process.exit(0);
  }

  // El enfoque vive dentro del actor al que se refiere y no toca la postura.
  // Se escribe en todos los avisos de la cuenta con el mismo texto, solo donde la mención sigue siendo neutral.
  const db = getDb();
  let updated = 0;
  for (let i = 0; i < accepted.length; i += 500) {
    const part = JSON.stringify(sanitizeJsonValue(accepted.slice(i, i + 500)));
    const rows = (await db.execute(sql`
      WITH answers AS (
        SELECT r.advertiser_id, r.creative_hash, jsonb_object_agg(a.entity_id, a.focus) AS by_entity
        FROM jsonb_to_recordset(${part}::text::jsonb) AS a(id text, entity_id text, focus jsonb)
        JOIN raw_ads r ON r.id = a.id
        GROUP BY 1, 2
      ), changed AS (
        SELECT c.id, jsonb_set(c.metadata, '{targets}', (
          SELECT jsonb_agg(CASE
            WHEN t->>'stance' = 'neutral' AND by_entity ? (t->>'entity_id')
              THEN t || jsonb_build_object('focus', by_entity->(t->>'entity_id'))
            ELSE t END ORDER BY n)
          FROM jsonb_array_elements(c.metadata->'targets') WITH ORDINALITY AS e(t, n)
        )) AS metadata
        FROM answers
        JOIN raw_ads r USING (advertiser_id, creative_hash)
        JOIN creative_classifications c ON c.raw_ad_id = r.id
        WHERE jsonb_typeof(c.metadata->'targets') = 'array' AND jsonb_array_length(c.metadata->'targets') > 0
      )
      UPDATE creative_classifications c SET metadata = changed.metadata
      FROM changed WHERE c.id = changed.id AND c.metadata IS DISTINCT FROM changed.metadata
      RETURNING c.id
    `)) as unknown as unknown[];
    updated += rows.length;
  }
  console.log(`Avisos actualizados: ${updated}. Copiados a textos idénticos: ${await propagateClassifications()}`);
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    console.error('Error al importar el enfoque:', err);
    process.exit(1);
  });
}
