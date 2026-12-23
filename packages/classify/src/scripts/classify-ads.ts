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
  // Proyección explícita de columnas escalares basada en rawAdsScalarColumns
  // excluyendo estrictamente raw_payload y limitando la consulta directamente en SQL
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

  // Find unclassified raw_ads with text, prioritized by highest historical USD spend and first_served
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
    console.log('No hay anuncios pendientes de clasificación en Neon.');
    return { processed: 0, classified: 0, skipped: 0, tableData: [] };
  }

  console.log(`Clasificando anuncios reales de Meta con OpenRouter (objetivo: ${batchLimit} clasificados)...`);

  const classifier = new AdClassifier();
  let classifiedCount = 0;
  let skippedCount = 0;
  const tableData: BatchClassifyItem[] = [];

  for (let i = 0; i < rows.length; i++) {
    if (tableData.length >= batchLimit) break;

    const row = rows[i]!;
    const ad: AdToClassify = {
      id: row.id,
      advertiserName: row.advertiser_name,
      title: row.title_text,
      body: row.body_text,
      spendUsdHistorical: parseFloat(row.spend_range_max_usd_historical || '0'),
    };

    process.stdout.write(`[${tableData.length + 1}/${batchLimit}] Analizando "${ad.id}" (${ad.advertiserName})... `);
    const res = await classifier.classifySingle(ad);

    if (res.executionTier === 'skipped_short_text') {
      skippedCount++;
      console.log(`SALTADO (texto corto o boilerplate)`);
      continue;
    }

    const firstTarget = res.classification.targets[0];
    const entityId = firstTarget?.entity_id ?? null;
    const stance =
      firstTarget?.stance ??
      res.classification.unlisted_targets[0]?.stance ??
      'neutral';
    const topic = res.classification.topics[0] ?? null;

    await db
      .insert(creativeClassifications)
      .values({
        id: `class:${row.id}`,
        rawAdId: row.id,
        entityId,
        topic,
        tone: res.classification.category,
        stance,
        classificationSource: 'llm',
        confidence: res.classification.overall_confidence.toFixed(4),
        unlistedTargetsJson: res.classification.unlisted_targets.map((u) => ({
          name: u.name,
          stance: u.stance,
        })),
        metadata: {
          category: res.classification.category,
          targets: res.classification.targets,
          topics: res.classification.topics,
          evidenceQuote: res.classification.evidence_quote,
          modelVersion: res.modelUsed,
        },
      })
      .onConflictDoUpdate({
        target: creativeClassifications.id,
        set: {
          entityId,
          topic,
          tone: res.classification.category,
          stance,
          confidence: res.classification.overall_confidence.toFixed(4),
          unlistedTargetsJson: res.classification.unlisted_targets.map((u) => ({
            name: u.name,
            stance: u.stance,
          })),
          metadata: {
            category: res.classification.category,
            targets: res.classification.targets,
            topics: res.classification.topics,
            evidenceQuote: res.classification.evidence_quote,
            modelVersion: res.modelUsed,
          },
        },
      });

    classifiedCount++;
    console.log(`OK -> ${res.classification.category} (${res.executionTier}, ${res.latencyMs}ms)`);

    const fullText = `${row.title_text ?? ''} ${row.body_text ?? ''}`.trim();
    const shortText = fullText.length > 36 ? `${fullText.slice(0, 33)}...` : fullText;

    const targetStr = res.classification.targets
      .map((t) => `${t.entity_id} (${t.stance})`)
      .join(', ');

    const unlistedStr = res.classification.unlisted_targets
      .map((u) => `${u.name} (${u.stance})`)
      .join(', ');

    tableData.push({
      pageName: row.advertiser_name,
      byline: row.byline,
      textSnippet: shortText,
      category: res.classification.category,
      targets: targetStr || '-',
      unlistedTargets: unlistedStr || '-',
      stance,
      confidence: res.classification.overall_confidence.toFixed(2),
      evidenceQuote: res.classification.evidence_quote,
      modelUsed: res.modelUsed,
    });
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
  console.log('📋 CLASIFICACIONES DE ANUNCIOS REALES DE META EN NEON');
  console.log('='.repeat(120));

  console.table(
    result.tableData.map((d, index) => ({
      '#': index + 1,
      Página: d.pageName.length > 20 ? `${d.pageName.slice(0, 18)}..` : d.pageName,
      Byline: d.byline ? (d.byline.length > 18 ? `${d.byline.slice(0, 16)}..` : d.byline) : '-',
      Texto: d.textSnippet,
      Categoría: d.category,
      Targets: d.targets,
      Unlisted: d.unlistedTargets,
      Postura: d.stance,
      Conf: d.confidence,
      Cita: d.evidenceQuote.length > 35 ? `${d.evidenceQuote.slice(0, 32)}...` : d.evidenceQuote,
    }))
  );

  console.log('='.repeat(120));
  console.log(`Clasificación batch finalizada: ${result.classified} guardados en Neon, ${result.skipped} salteados por texto corto.`);
  console.log('='.repeat(120));
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error('Error en clasificación batch:', err);
    process.exit(1);
  });
}
