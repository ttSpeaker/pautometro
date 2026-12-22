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
import { creativeClassifications } from '@gastos/db/schema';
import { AdClassifier } from '../llm/client.js';
import type { AdToClassify } from '../types.js';

export async function runBatchClassification(): Promise<{
  processed: number;
  classified: number;
  skipped: number;
}> {
  const batchLimit = parseInt(process.env['CLASSIFY_BATCH_LIMIT'] || '50', 10);
  const db = getDb();

  // Find unclassified raw_ads that have creative_hash
  const unclassified = await db.execute(
    sql.raw(`
      SELECT r.id, r.creative_hash, r.body_text, r.title_text, a.name as advertiser_name,
             r.spend_range_max_usd_historical
      FROM raw_ads r
      JOIN advertisers a ON r.advertiser_id = a.id
      LEFT JOIN creative_classifications c ON r.id = c.raw_ad_id
      WHERE c.id IS NULL
      ORDER BY coalesce(r.spend_range_max_usd_historical, 0) DESC
      LIMIT ${batchLimit}
    `)
  );

  const rows = unclassified as unknown as Array<{
    id: string;
    creative_hash: string | null;
    body_text: string | null;
    title_text: string | null;
    advertiser_name: string;
    spend_range_max_usd_historical: string | null;
  }>;

  if (rows.length === 0) {
    console.log('No hay anuncios pendientes de clasificación en Neon.');
    return { processed: 0, classified: 0, skipped: 0 };
  }

  const classifier = new AdClassifier();
  let classifiedCount = 0;
  let skippedCount = 0;

  for (const row of rows) {
    const ad: AdToClassify = {
      id: row.id,
      advertiserName: row.advertiser_name,
      title: row.title_text,
      body: row.body_text,
      spendUsdHistorical: parseFloat(row.spend_range_max_usd_historical || '0'),
    };

    const res = await classifier.classifySingle(ad);

    if (res.executionTier === 'skipped_short_text') {
      skippedCount++;
      continue;
    }

    const firstTarget = res.classification.targets[0];
    const entityId = firstTarget?.entity_id ?? null;
    const stance = firstTarget?.stance ?? 'neutral';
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
  }

  return {
    processed: rows.length,
    classified: classifiedCount,
    skipped: skippedCount,
  };
}

async function main() {
  const result = await runBatchClassification();
  console.log(`Clasificación batch finalizada: ${result.classified} guardados, ${result.skipped} salteados por texto corto.`);
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error('Error en clasificación batch:', err);
    process.exit(1);
  });
}
