import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
dotenv.config({ path: path.join(ROOT, '.env') });

import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { loadEntitiesJson } from '@gastos/shared';
import { getDb } from '@gastos/db/client';
import { creativeClassifications } from '@gastos/db/schema';
import { isLiteralQuote, pickPrimaryTarget } from '../llm/evidence-guard.js';
import { adCategorySchema } from '../types.js';
import { propagateClassifications, sanitizeJsonValue } from './classify-ads.js';

const answerSchema = z.object({
  id: z.string(),
  categoria: adCategorySchema,
  temas: z.array(z.string()).min(1).max(3),
  actores: z.array(
    z.object({
      entity_id: z.string().nullable(),
      nombre: z.string().min(1),
      postura: z.enum(['a_favor', 'en_contra', 'neutral']),
      cita: z.string().min(1),
    })
  ),
  dudoso: z.boolean(),
});
export type GeminiAnswer = z.infer<typeof answerSchema>;

export interface PendingAd {
  id: string;
  anunciante: string;
  titulo: string | null;
  texto: string;
}

export type Decision = 'ok' | 'neutral';

const STANCES = { a_favor: 'for', en_contra: 'against', neutral: 'neutral' } as const;

/** Verbos con los que un texto cuenta el juicio de otra persona. */
const REPORTED_SPEECH =
  /\b(cuestion[oó]|critic[oó]|acus[oó]|dijo|afirm[oó]|asegur[oó]|sostuvo|denunci[oó]|apunt[oó]|reclam[oó]|se[nñ]al[oó]|advirti[oó]|destac[oó]|elogi[oó]|respald[oó]|celebr[oó]|rechaz[oó])(?![\p{L}])/iu;

/** Una etiqueta o mención suelta no elogia ni critica: no alcanza para asignar postura. */
const isBareTag = (quote: string): boolean => !/\p{L}/u.test(quote.replace(/[#@][\p{L}\p{N}_.]+/gu, ''));

/** Motivo por el que una postura necesita una segunda lectura antes de publicarse, o null. */
export function reviewReason(answer: GeminiAnswer): string | null {
  const stances = answer.actores.filter((a) => a.postura !== 'neutral' && !isBareTag(a.cita));
  if (stances.length === 0) return null;
  if (answer.dudoso) return 'marcado como dudoso';
  if (answer.categoria === 'news_coverage') return 'postura en una nota informativa';
  if (stances.some((a) => REPORTED_SPEECH.test(a.cita))) return 'la cita puede ser la voz de otra persona';
  return null;
}

/** Convierte una respuesta en la fila que usa el resto del sistema. Falla si algo no se puede verificar. */
export function toClassification(
  raw: unknown,
  ad: PendingAd,
  catalog: Set<string>,
  model: string,
  decision?: Decision
): typeof creativeClassifications.$inferInsert {
  const answer = answerSchema.parse(raw);
  if (answer.id !== ad.id) throw new Error(`id ${answer.id}; se esperaba ${ad.id}`);
  const text = `${ad.titulo ?? ''} ${ad.texto}`;
  for (const a of answer.actores) {
    if (a.entity_id !== null && !catalog.has(a.entity_id)) throw new Error(`entidad fuera del catálogo: ${a.entity_id}`);
    // Una cita compuesta solo por emojis no tiene palabras que comparar
    if (!text.includes(a.cita) && !isLiteralQuote(a.cita, text)) throw new Error(`la cita no es textual: "${a.cita}"`);
  }

  const actors = answer.actores.map((a) => ({
    ...a,
    stance: decision === 'neutral' || isBareTag(a.cita) ? ('neutral' as const) : STANCES[a.postura],
  }));
  const targets = actors.flatMap((a) =>
    a.entity_id === null ? [] : [{ entity_id: a.entity_id, evidence: a.cita, stance: a.stance, confidence: 1 }]
  );
  const unlisted = actors.filter((a) => a.entity_id === null).map((a) => ({ name: a.nombre, stance: a.stance }));
  const primary = pickPrimaryTarget(targets);

  return {
    id: `class:${ad.id}`,
    rawAdId: ad.id,
    entityId: primary?.entity_id ?? null,
    topic: answer.temas[0] ?? null,
    tone: answer.categoria,
    stance: primary?.stance ?? unlisted[0]?.stance ?? 'neutral',
    classificationSource: 'llm',
    // Gemini CLI no informa un nivel de certeza: no se inventa uno
    confidence: null,
    unlistedTargetsJson: sanitizeJsonValue(unlisted),
    metadata: sanitizeJsonValue({
      category: answer.categoria,
      targets: targets.map(({ confidence: _confidence, ...t }) => t),
      topics: answer.temas,
      evidenceQuote: primary?.evidence ?? actors[0]?.cita ?? null,
      modelVersion: model,
      importedFrom: 'gemini-cli',
      ...(decision ? { reviewDecision: decision } : {}),
    }),
  };
}

const readLines = (file: string): unknown[] =>
  fs.readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).map((l): unknown => JSON.parse(l));

/** Sin `--write` solo informa. Con `--write` exige `--model`, porque cada dato publicado dice qué modelo lo produjo. */
async function main(): Promise<void> {
  const write = process.argv.includes('--write');
  const modelIndex = process.argv.indexOf('--model');
  const model = modelIndex > 0 ? process.argv[modelIndex + 1] : undefined;
  if (write && !model) throw new Error('Falta --model "nombre del modelo que usó Gemini CLI"');

  const inDir = path.join(ROOT, 'gemini/entrada');
  const outDir = path.join(ROOT, 'gemini/respuestas');
  const reviewFile = path.join(ROOT, 'data/review/pendientes-a-revisar.json');
  const decisionsFile = path.join(ROOT, 'data/review/pendientes-decisiones.json');
  const decisions = fs.existsSync(decisionsFile)
    ? z.record(z.enum(['ok', 'neutral'])).parse(JSON.parse(fs.readFileSync(decisionsFile, 'utf8')))
    : {};
  const catalog = new Set(loadEntitiesJson().map((e) => e.id));

  const ready: Array<typeof creativeClassifications.$inferInsert> = [];
  const review: object[] = [];
  const errors: string[] = [];
  const files = fs.readdirSync(outDir).filter((f) => /^pendientes-\d+\.jsonl$/.test(f)).sort();
  for (const file of files) {
    const ads = readLines(path.join(inDir, file)) as PendingAd[];
    const answers = readLines(path.join(outDir, file));
    ads.forEach((ad, i) => {
      try {
        const decision = decisions[ad.id];
        const row = toClassification(answers[i], ad, catalog, model ?? 'sin informar', decision);
        const reason = decision ? null : reviewReason(answerSchema.parse(answers[i]));
        if (reason) review.push({ motivo: reason, ...ad, respuesta: answers[i] });
        else ready.push(row);
      } catch (err) {
        errors.push(`${file} línea ${i + 1}: ${err instanceof Error ? err.message : String(err)}`);
      }
    });
  }

  fs.mkdirSync(path.dirname(reviewFile), { recursive: true });
  fs.writeFileSync(reviewFile, JSON.stringify(review, null, 1));
  console.log(`${files.length} lotes: ${ready.length} listos, ${review.length} para revisar (${reviewFile}), ${errors.length} con errores`);
  for (const e of errors.slice(0, 20)) console.log(`  ${e}`);

  const db = getDb();
  // Un texto ya clasificado por otra vía no se pisa; lo importado antes de Gemini sí se actualiza
  const taken = new Set(
    (
      (await db.execute(sql`
        SELECT DISTINCT r.id
        FROM raw_ads r
        JOIN raw_ads same ON same.advertiser_id = r.advertiser_id AND same.creative_hash = r.creative_hash
        JOIN creative_classifications c ON c.raw_ad_id = same.id
        WHERE r.id = ANY(${sql.param(ready.map((r) => r.rawAdId))}::text[])
          AND c.metadata->>'importedFrom' IS DISTINCT FROM 'gemini-cli'
      `)) as unknown as Array<{ id: string }>
    ).map((r) => r.id)
  );
  const rows = ready.filter((r) => !taken.has(r.rawAdId));
  console.log(`${taken.size} ya tenían clasificación y no se tocan; ${rows.length} para guardar`);
  if (!write) {
    console.log('Simulación: no se escribió nada. Para guardar: --write --model "..."');
    process.exit(0);
  }

  for (let i = 0; i < rows.length; i += 200) {
    await db
      .insert(creativeClassifications)
      .values(rows.slice(i, i + 200))
      .onConflictDoUpdate({
        target: creativeClassifications.id,
        set: {
          entityId: sql`excluded.entity_id`,
          topic: sql`excluded.topic`,
          tone: sql`excluded.tone`,
          stance: sql`excluded.stance`,
          classificationSource: sql`excluded.classification_source`,
          confidence: sql`excluded.confidence`,
          unlistedTargetsJson: sql`excluded.unlisted_targets_json`,
          metadata: sql`excluded.metadata`,
          createdAt: new Date(),
        },
      });
  }
  console.log(`Guardadas: ${rows.length}. Copiadas a textos idénticos: ${await propagateClassifications()}`);
  process.exit(0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err: unknown) => {
    console.error('Error al importar las respuestas de Gemini:', err);
    process.exit(1);
  });
}
