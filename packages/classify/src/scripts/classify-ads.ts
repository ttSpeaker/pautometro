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

export function buildPendingAdsQuery(limit: number): string {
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

  return `
    SELECT ${cols}
    FROM raw_ads r
    JOIN advertisers a ON r.advertiser_id = a.id
    LEFT JOIN creative_classifications c ON r.id = c.raw_ad_id
    WHERE c.id IS NULL
      AND (length(coalesce(r.body_text, '')) + length(coalesce(r.title_text, ''))) >= 20
    ORDER BY r.spend_range_max_usd_historical DESC NULLS LAST, r.first_served DESC
    LIMIT ${limit}
  `.trim();
}

export async function runBatchClassification(): Promise<{
  processed: number;
  classified: number;
  skipped: number;
  tableData: BatchClassifyItem[];
}> {
  const batchLimit = parseInt(process.env['CLASSIFY_BATCH_LIMIT'] || '15', 10);
  const db = getDb();

  const querySql = buildPendingAdsQuery(batchLimit);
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

  const classifier = new AdClassifier();
  let classifiedCount = 0;
  let skippedCount = 0;
  const tableData: BatchClassifyItem[] = [];

  for (let i = 0; i < rows.length; i++) {
    if (tableData.length >= batchLimit) break;

    const row = rows[i]!;
    const ad: AdToClassify = {
      id: row.id,
      advertiserName: sanitizeUnicodeString(row.advertiser_name),
      title: row.title_text ? sanitizeUnicodeString(row.title_text) : null,
      body: row.body_text ? sanitizeUnicodeString(row.body_text) : null,
      spendUsdHistorical: parseFloat(row.spend_range_max_usd_historical || '0'),
    };

    try {
      process.stdout.write(`[${tableData.length + 1}/${batchLimit}] Analizando "${ad.id}" (${ad.advertiserName})... `);
      const res = await classifier.classifySingle(ad);

      if (res.executionTier === 'skipped_short_text') {
        skippedCount++;
        console.log('SALTADO (texto corto o boilerplate)');
        continue;
      }

      const firstTarget = res.classification.targets[0];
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
        evidenceQuote: res.classification.evidence_quote,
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
            confidence: res.classification.overall_confidence.toFixed(4),
            unlistedTargetsJson: sanitizedUnlisted,
            metadata: sanitizedMetadata,
          },
        });

      classifiedCount++;
      console.log(`OK -> ${tone} (${res.executionTier}, ${res.latencyMs}ms)`);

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
      skippedCount++;
      const message = itemErr instanceof Error ? itemErr.message : String(itemErr);
      console.warn(`\n[WARN] Error procesando "${row.id}" (${ad.advertiserName}): ${message}`);
    }
  }

  return {
    processed: rows.length,
    classified: classifiedCount,
    skipped: skippedCount,
    tableData,
  };
}

async function main() {
  const result = await runBatchClassification();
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
