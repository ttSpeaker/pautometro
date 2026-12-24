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

import { sql } from 'drizzle-orm';
import { getDb } from '@gastos/db/client';
import { creativeClassifications, rawAdsScalarColumns } from '@gastos/db/schema';
import { AdClassifier } from '../llm/client.js';
import { pickPrimaryTarget } from '../llm/evidence-guard.js';
import type { AdToClassify } from '../types.js';

export interface BatchClassifyItem {
  pageName: string;
  byline: string | null;
  textSnippet: string;
  category: string;
  targets: string;
  unlistedTargets: string;
  stance: string;
  confidence: string;
  evidenceQuote: string;
  modelUsed: string;
}

export interface PrioritizedAdCandidate {
  id: string;
  advertiser_name: string;
  spend_range_max_usd_historical?: number | string | null | undefined;
  first_served?: Date | string | null | undefined;
  [key: string]: unknown;
}

export function sanitizeUnicodeString(value: string): string {
  return value
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .replace(/\u0000/g, '');
}

export function sanitizeJsonValue<T>(value: T): T {
  if (typeof value === 'string') {
    return sanitizeUnicodeString(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeJsonValue(item)) as T;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).map(([k, v]) => [
      sanitizeUnicodeString(k),
      sanitizeJsonValue(v),
    ]);
    return Object.fromEntries(entries) as T;
  }
  return value;
}

function truncateCodePoints(value: string, maxCodePoints: number): string {
  const chars = [...value];
  return chars.length > maxCodePoints ? `${chars.slice(0, maxCodePoints - 3).join('')}...` : value;
}

export function sortAdsBySpendPriority<T extends PrioritizedAdCandidate>(ads: T[]): T[] {
  return [...ads].sort((a, b) => {
    const spendA =
      a.spend_range_max_usd_historical !== null && a.spend_range_max_usd_historical !== undefined
        ? typeof a.spend_range_max_usd_historical === 'number'
          ? a.spend_range_max_usd_historical
          : parseFloat(String(a.spend_range_max_usd_historical))
        : null;

    const spendB =
      b.spend_range_max_usd_historical !== null && b.spend_range_max_usd_historical !== undefined
        ? typeof b.spend_range_max_usd_historical === 'number'
          ? b.spend_range_max_usd_historical
          : parseFloat(String(b.spend_range_max_usd_historical))
        : null;

    // spend_range_max_usd_historical DESC NULLS LAST
    if (spendA !== null && spendB === null) return -1;
    if (spendA === null && spendB !== null) return 1;
    if (spendA !== null && spendB !== null && spendA !== spendB) {
      return spendB - spendA;
    }

    // first_served DESC
    const timeA = a.first_served ? new Date(a.first_served).getTime() : 0;
    const timeB = b.first_served ? new Date(b.first_served).getTime() : 0;
    return timeB - timeA;
  });
}

export function buildPendingAdsQuery(limit: number, thirdPartyOnly = false): string {
  const cols = [
    `r.${rawAdsScalarColumns.id.name}`,
    `r.${rawAdsScalarColumns.platform.name}`,
    `r.${rawAdsScalarColumns.creativeHash.name}`,
    `r.${rawAdsScalarColumns.bodyText.name}`,
    `r.${rawAdsScalarColumns.titleText.name}`,
    'a.name as advertiser_name',
    'a.byline',
    `r.${rawAdsScalarColumns.spendRangeMaxUsdHistorical.name}`,
    `r.${rawAdsScalarColumns.firstServed.name}`,
  ].join(', ');

  // Un solo aviso por cuenta y texto: los repetidos reciben la clasificación por copia
  return `
    WITH classified_texts AS (
      SELECT DISTINCT r2.advertiser_id, r2.creative_hash
      FROM creative_classifications c2
      JOIN raw_ads r2 ON r2.id = c2.raw_ad_id
      WHERE r2.creative_hash IS NOT NULL
    ),
    pending AS (
      SELECT ${cols},
        sum(r.spend_range_max_usd_historical) OVER (PARTITION BY r.advertiser_id, r.creative_hash) AS text_spend_usd,
        row_number() OVER (
          PARTITION BY r.advertiser_id, r.creative_hash
          ORDER BY r.spend_range_max_usd_historical DESC NULLS LAST, r.first_served DESC
        ) AS text_rank
      FROM raw_ads r
      JOIN advertisers a ON r.advertiser_id = a.id
      LEFT JOIN classified_texts c ON c.advertiser_id = r.advertiser_id AND c.creative_hash = r.creative_hash
      WHERE c.creative_hash IS NULL
        AND r.creative_hash IS NOT NULL${thirdPartyOnly ? "\n        AND a.match_source IS DISTINCT FROM 'verified'" : ''}
        AND (length(coalesce(r.body_text, '')) + length(coalesce(r.title_text, ''))) >= 20
        AND coalesce(r.body_text, '') NOT ILIKE '%account or page we later disabled%'
        AND coalesce(r.body_text, '') NOT ILIKE '%follow our advertising standards%'
    )
    SELECT * FROM pending
    WHERE text_rank = 1
    ORDER BY text_spend_usd DESC NULLS LAST, first_served DESC
    LIMIT ${limit}
  `.trim();
}

/**
 * Posturas de terceros asignadas por otro modelo: un aviso por cuenta y texto, por gasto.
 * Al rehacerse cambian de `modelVersion`, así que la cola se puede retomar donde quedó.
 */
export function buildReclassifyQuery(limit: number, model: string): string {
  return `
    WITH stale AS (
      SELECT r.id, r.platform, r.creative_hash, r.body_text, r.title_text, a.name AS advertiser_name, a.byline,
        r.spend_range_max_usd_historical, r.first_served,
        sum(r.spend_range_max_usd_historical) OVER (PARTITION BY r.advertiser_id, r.creative_hash) AS text_spend_usd,
        bool_or(c.stance <> 'neutral' AND c.metadata->>'modelVersion' IS DISTINCT FROM '${model.replace(/'/g, "''")}')
          OVER (PARTITION BY r.advertiser_id, r.creative_hash) AS needs_review,
        bool_or(c.classification_source = 'manual' OR (c.classification_source = 'llm' AND c.metadata->>'modelVersion' = '${model.replace(/'/g, "''")}'))
          OVER (PARTITION BY r.advertiser_id, r.creative_hash) AS already_done,
        row_number() OVER (
          PARTITION BY r.advertiser_id, r.creative_hash
          ORDER BY (c.classification_source = 'llm') DESC, r.spend_range_max_usd_historical DESC NULLS LAST, r.id
        ) AS text_rank
      FROM creative_classifications c
      JOIN raw_ads r ON r.id = c.raw_ad_id
      JOIN advertisers a ON a.id = r.advertiser_id
      WHERE r.creative_hash IS NOT NULL
        AND a.match_source IS DISTINCT FROM 'verified'
        AND coalesce(r.body_text, '') NOT ILIKE '%account or page we later disabled%'
        AND coalesce(r.body_text, '') NOT ILIKE '%follow our advertising standards%'
    )
    SELECT * FROM stale
    WHERE text_rank = 1 AND needs_review AND NOT already_done
    ORDER BY text_spend_usd DESC NULLS LAST, id
    LIMIT ${limit}
  `.trim();
}

/**
 * Copia la clasificación de un aviso a los demás avisos de la misma cuenta con el mismo texto.
 * Vale la más reciente de cada texto. Idempotente, y nunca pisa una clasificación manual.
 */
export function buildPropagateQuery(): string {
  return `
    WITH source AS (
      SELECT DISTINCT ON (r.advertiser_id, r.creative_hash)
        r.advertiser_id, r.creative_hash, c.*
      FROM creative_classifications c
      JOIN raw_ads r ON r.id = c.raw_ad_id
      WHERE r.creative_hash IS NOT NULL AND c.classification_source <> 'propagated'
      ORDER BY r.advertiser_id, r.creative_hash, (c.classification_source = 'manual') DESC, c.created_at DESC, c.id
    )
    INSERT INTO creative_classifications AS t
      (id, raw_ad_id, entity_id, topic, tone, stance, classification_source, confidence, unlisted_targets_json, metadata)
    SELECT 'class:' || r.id, r.id, s.entity_id, s.topic, s.tone, s.stance, 'propagated', s.confidence,
      s.unlisted_targets_json, coalesce(s.metadata, '{}'::jsonb) || jsonb_build_object('propagatedFrom', s.raw_ad_id)
    FROM raw_ads r
    JOIN source s ON s.advertiser_id = r.advertiser_id AND s.creative_hash = r.creative_hash
    WHERE r.id <> s.raw_ad_id
    ON CONFLICT (id) DO UPDATE SET
      entity_id = excluded.entity_id, topic = excluded.topic, tone = excluded.tone, stance = excluded.stance,
      classification_source = 'propagated', confidence = excluded.confidence,
      unlisted_targets_json = excluded.unlisted_targets_json, metadata = excluded.metadata
    WHERE t.classification_source <> 'manual' AND t.metadata IS DISTINCT FROM excluded.metadata
    RETURNING id
  `.trim();
}

export async function propagateClassifications(): Promise<number> {
  const rows = await getDb().execute(sql.raw(buildPropagateQuery()));
  return (rows as unknown as Array<{ id: string }>).length;
}

/** Sin saldo o con el tope de la clave alcanzado, seguir solo acumularía errores. */
export function isBudgetError(err: unknown): boolean {
  const status = (err as { status?: number } | null)?.status;
  const message = err instanceof Error ? err.message : '';
  return status === 402 || (status === 403 && /limit|credit/i.test(message));
}

const CONCURRENCY = 8;

export async function runBatchClassification(options: { reclassify?: boolean; thirdPartyOnly?: boolean } = {}): Promise<{
  processed: number;
  classified: number;
  skipped: number;
  tableData: BatchClassifyItem[];
}> {
  const batchLimit = parseInt(process.env['CLASSIFY_BATCH_LIMIT'] || '15', 10);
  const db = getDb();

  const classifier = new AdClassifier();
  const querySql = options.reclassify
    ? buildReclassifyQuery(batchLimit, classifier.getFastModel())
    : buildPendingAdsQuery(batchLimit, options.thirdPartyOnly);
  const unclassified = await db.execute(sql.raw(querySql));

  const rows = unclassified as unknown as Array<{
    id: string;
    platform: string;
    creative_hash: string | null;
    body_text: string | null;
    title_text: string | null;
    advertiser_name: string;
    byline: string | null;
    spend_range_max_usd_historical: string | null;
    first_served: Date | string | null;
  }>;

  if (rows.length === 0) {
    console.log('No hay anuncios pendientes de clasificacion en Neon.');
    return { processed: 0, classified: 0, skipped: 0, tableData: [] };
  }

  console.log(`Clasificando anuncios con OpenRouter (objetivo: ${batchLimit} clasificados)...`);

  let classifiedCount = 0;
  let skippedCount = 0;
  const tableData: BatchClassifyItem[] = [];

  let outOfBudget = false;
  const processRow = async (row: (typeof rows)[number]): Promise<void> => {
    const ad: AdToClassify = {
      id: row.id,
      advertiserName: sanitizeUnicodeString(row.advertiser_name),
      title: row.title_text ? sanitizeUnicodeString(row.title_text) : null,
      body: row.body_text ? sanitizeUnicodeString(row.body_text) : null,
      spendUsdHistorical: parseFloat(row.spend_range_max_usd_historical || '0'),
    };

    try {
      const res = await classifier.classifySingle(ad);

      if (res.executionTier === 'skipped_short_text') {
        skippedCount++;
        console.log(`${ad.id} SALTADO (texto corto o boilerplate)`);
        return;
      }

      const firstTarget = pickPrimaryTarget(res.classification.targets);
      const entityId = firstTarget?.entity_id ? sanitizeUnicodeString(firstTarget.entity_id) : null;
      const rawStance =
        firstTarget?.stance ??
        res.classification.unlisted_targets[0]?.stance ??
        'neutral';
      const stance = sanitizeUnicodeString(rawStance);
      const topic = res.classification.topics[0]
        ? sanitizeUnicodeString(res.classification.topics[0])
        : null;
      const tone = sanitizeUnicodeString(res.classification.category);

      const sanitizedUnlisted = sanitizeJsonValue(
        res.classification.unlisted_targets.map((u) => ({
          name: u.name,
          stance: u.stance,
        }))
      );

      const sanitizedMetadata = sanitizeJsonValue({
        category: res.classification.category,
        targets: res.classification.targets,
        topics: res.classification.topics,
        evidenceQuote: (firstTarget?.stance !== 'neutral' && firstTarget?.evidence) || res.classification.evidence_quote,
        modelVersion: res.modelUsed,
      });

      await db
        .insert(creativeClassifications)
        .values({
          id: `class:${row.id}`,
          rawAdId: row.id,
          entityId,
          topic,
          tone,
          stance,
          classificationSource: 'llm',
          confidence: res.classification.overall_confidence.toFixed(4),
          unlistedTargetsJson: sanitizedUnlisted,
          metadata: sanitizedMetadata,
        })
        .onConflictDoUpdate({
          target: creativeClassifications.id,
          set: {
            entityId,
            topic,
            tone,
            stance,
            classificationSource: 'llm',
            confidence: res.classification.overall_confidence.toFixed(4),
            unlistedTargetsJson: sanitizedUnlisted,
            metadata: sanitizedMetadata,
            createdAt: new Date(),
          },
        });

      classifiedCount++;
      console.log(`[${classifiedCount}/${rows.length}] ${ad.id} OK -> ${tone}/${stance} (${res.latencyMs}ms, USD ${res.costUsd.toFixed(5)})`);

      const fullText = `${ad.title ?? ''} ${ad.body ?? ''}`.trim();
      const shortText = truncateCodePoints(fullText, 36);

      const targetStr = res.classification.targets
        .map((t) => `${sanitizeUnicodeString(t.entity_id)} (${sanitizeUnicodeString(t.stance)})`)
        .join(', ');

      const unlistedStr = res.classification.unlisted_targets
        .map((u) => `${sanitizeUnicodeString(u.name)} (${sanitizeUnicodeString(u.stance)})`)
        .join(', ');

      const cleanEvidence = sanitizeUnicodeString(res.classification.evidence_quote);

      tableData.push({
        pageName: ad.advertiserName,
        byline: row.byline ? sanitizeUnicodeString(row.byline) : null,
        textSnippet: shortText,
        category: tone,
        targets: targetStr || '-',
        unlistedTargets: unlistedStr || '-',
        stance,
        confidence: res.classification.overall_confidence.toFixed(2),
        evidenceQuote: cleanEvidence,
        modelUsed: res.modelUsed,
      });
    } catch (itemErr: unknown) {
      if (isBudgetError(itemErr)) {
        if (!outOfBudget) console.warn('[WARN] Saldo o tope de OpenRouter agotado: se detiene la tanda.');
        outOfBudget = true;
        return;
      }
      skippedCount++;
      const message = itemErr instanceof Error ? itemErr.message : String(itemErr);
      console.warn(`\n[WARN] Error procesando "${row.id}" (${ad.advertiserName}): ${message}`);
    }
  };

  const queue = [...rows];
  const worker = async (): Promise<void> => {
    for (let row = queue.shift(); row && !outOfBudget; row = queue.shift()) await processRow(row);
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  return {
    processed: rows.length,
    classified: classifiedCount,
    skipped: skippedCount,
    tableData,
  };
}

async function main() {
  if (process.argv.includes('--propagate-only')) {
    console.log(`Clasificaciones copiadas a textos idénticos: ${await propagateClassifications()}`);
    process.exit(0);
  }
  const result = await runBatchClassification({
    reclassify: process.argv.includes('--reclassify'),
    thirdPartyOnly: process.argv.includes('--third-party-only'),
  });
  console.log(`Clasificaciones copiadas a textos idénticos: ${await propagateClassifications()}`);
  console.log('\n' + '='.repeat(120));
  console.log('CLASIFICACIONES DE ANUNCIOS REALES DE META EN NEON');
  console.log('='.repeat(120));

  console.table(
    result.tableData.map((d, index) => ({
      '#': index + 1,
      Pagina: truncateCodePoints(d.pageName, 20),
      Byline: d.byline ? truncateCodePoints(d.byline, 18) : '-',
      Texto: d.textSnippet,
      Categoria: d.category,
      Targets: d.targets,
      Unlisted: d.unlistedTargets,
      Postura: d.stance,
      Conf: d.confidence,
      Cita: truncateCodePoints(d.evidenceQuote, 35),
    }))
  );

  console.log('='.repeat(120));
  console.log(`Clasificacion batch finalizada: ${result.classified} guardados en Neon, ${result.skipped} salteados/fallidos.`);
  console.log('='.repeat(120));
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error('Error en clasificacion batch:', err);
    process.exit(1);
  });
}
