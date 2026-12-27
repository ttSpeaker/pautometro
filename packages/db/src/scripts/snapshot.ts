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

import { getDb } from '../client.js';
import { dailySnapshots } from '../schema/index.js';
import { sql } from 'drizzle-orm';
import { publishedAdsSql } from '@gastos/shared';

export interface SnapshotResult {
  snapshotDate: string;
  recordsInserted: number;
  platformSummary: Array<{
    platform: string;
    adsCount: number;
    spendArs: number;
    spendUsd: number;
  }>;
  entitySummaryCount: number;
}

export async function runDailySnapshot(customDate?: string): Promise<SnapshotResult> {
  const db = getDb();
  const snapshotDate = customDate ?? new Date().toISOString().slice(0, 10);

  console.log(`Iniciando generación de snapshot diario para fecha UTC: ${snapshotDate}...`);

  // 1. Totales acumulados por plataforma
  const platformRows = (await db.execute(sql`
    SELECT 
      platform,
      count(distinct id)::int as ads_count,
      coalesce(sum(coalesce(spend_range_max_ars, spend_range_min_ars, 0)), 0)::numeric as spend_ars,
      coalesce(sum(coalesce(spend_range_max_usd_historical, spend_range_min_usd_historical, 0)), 0)::numeric as spend_usd
    FROM raw_ads
    WHERE ${sql.raw(publishedAdsSql('raw_ads'))}
    GROUP BY platform
  `)) as unknown as Array<{
    platform: string;
    ads_count: number;
    spend_ars: string;
    spend_usd: string;
  }>;

  const recordsToInsert: Array<{
    id: string;
    snapshotDate: string;
    platform: string;
    entityId: string | null;
    advertiserId: string | null;
    totalSpendArs: string;
    totalSpendUsd: string;
    activeAdsCount: number;
    metrics: Record<string, unknown>;
  }> = [];

  let totalAllAds = 0;
  let totalAllSpendArs = 0;
  let totalAllSpendUsd = 0;

  const platformSummary: SnapshotResult['platformSummary'] = [];

  for (const row of platformRows) {
    const adsCount = Number(row.ads_count);
    const spendArs = parseFloat(row.spend_ars);
    const spendUsd = parseFloat(row.spend_usd);

    totalAllAds += adsCount;
    totalAllSpendArs += spendArs;
    totalAllSpendUsd += spendUsd;

    platformSummary.push({
      platform: row.platform,
      adsCount,
      spendArs,
      spendUsd,
    });

    recordsToInsert.push({
      id: `snap:${snapshotDate}:${row.platform}:global`,
      snapshotDate,
      platform: row.platform,
      entityId: null,
      advertiserId: null,
      totalSpendArs: spendArs.toFixed(2),
      totalSpendUsd: spendUsd.toFixed(2),
      activeAdsCount: adsCount,
      metrics: {
        scope: 'platform_global',
        updatedAt: new Date().toISOString(),
      },
    });
  }

  // Resumen global consolidado 'all'
  recordsToInsert.push({
    id: `snap:${snapshotDate}:all:global`,
    snapshotDate,
    platform: 'all',
    entityId: null,
    advertiserId: null,
    totalSpendArs: totalAllSpendArs.toFixed(2),
    totalSpendUsd: totalAllSpendUsd.toFixed(2),
    activeAdsCount: totalAllAds,
    metrics: {
      scope: 'total_consolidated',
      updatedAt: new Date().toISOString(),
    },
  });

  // 2. Totales acumulados por entidad y plataforma
  const entityRows = (await db.execute(sql`
    SELECT 
      c.entity_id,
      r.platform,
      count(distinct r.id)::int as ads_count,
      coalesce(sum(coalesce(r.spend_range_max_ars, r.spend_range_min_ars, 0)), 0)::numeric as spend_ars,
      coalesce(sum(coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0)), 0)::numeric as spend_usd
    FROM creative_classifications c
    JOIN raw_ads r ON c.raw_ad_id = r.id
    WHERE c.entity_id IS NOT NULL AND ${sql.raw(publishedAdsSql('r'))}
    GROUP BY c.entity_id, r.platform
  `)) as unknown as Array<{
    entity_id: string;
    platform: string;
    ads_count: number;
    spend_ars: string;
    spend_usd: string;
  }>;

  const entityCombinedMap = new Map<
    string,
    { adsCount: number; spendArs: number; spendUsd: number }
  >();

  for (const row of entityRows) {
    const adsCount = Number(row.ads_count);
    const spendArs = parseFloat(row.spend_ars);
    const spendUsd = parseFloat(row.spend_usd);

    recordsToInsert.push({
      id: `snap:${snapshotDate}:${row.platform}:ent:${row.entity_id}`,
      snapshotDate,
      platform: row.platform,
      entityId: row.entity_id,
      advertiserId: null,
      totalSpendArs: spendArs.toFixed(2),
      totalSpendUsd: spendUsd.toFixed(2),
      activeAdsCount: adsCount,
      metrics: {
        entityId: row.entity_id,
        platform: row.platform,
      },
    });

    const curr = entityCombinedMap.get(row.entity_id) ?? {
      adsCount: 0,
      spendArs: 0,
      spendUsd: 0,
    };
    curr.adsCount += adsCount;
    curr.spendArs += spendArs;
    curr.spendUsd += spendUsd;
    entityCombinedMap.set(row.entity_id, curr);
  }

  // Agregar totales consolidados por entidad ('all')
  for (const [entityId, totals] of entityCombinedMap.entries()) {
    recordsToInsert.push({
      id: `snap:${snapshotDate}:all:ent:${entityId}`,
      snapshotDate,
      platform: 'all',
      entityId,
      advertiserId: null,
      totalSpendArs: totals.spendArs.toFixed(2),
      totalSpendUsd: totals.spendUsd.toFixed(2),
      activeAdsCount: totals.adsCount,
      metrics: {
        entityId,
        platform: 'all',
      },
    });
  }

  // 3. Inserción idempotente (ON CONFLICT DO UPDATE)
  if (recordsToInsert.length > 0) {
    for (const record of recordsToInsert) {
      await db
        .insert(dailySnapshots)
        .values({
          id: record.id,
          snapshotDate: record.snapshotDate,
          platform: record.platform,
          entityId: record.entityId,
          advertiserId: record.advertiserId,
          totalSpendArs: record.totalSpendArs,
          totalSpendUsd: record.totalSpendUsd,
          activeAdsCount: record.activeAdsCount,
          metrics: record.metrics,
        })
        .onConflictDoUpdate({
          target: dailySnapshots.id,
          set: {
            totalSpendArs: sql`excluded.total_spend_ars`,
            totalSpendUsd: sql`excluded.total_spend_usd`,
            activeAdsCount: sql`excluded.active_ads_count`,
            metrics: sql`excluded.metrics`,
            createdAt: sql`now()`,
          },
        });
    }
  }

  console.log(`✅ Snapshot diario ${snapshotDate} persistido en Neon:`);
  console.log(`- Registros insertados/actualizados: ${recordsToInsert.length}`);
  console.log(`- Resumen por plataforma:`);
  for (const p of platformSummary) {
    console.log(
      `  * ${p.platform}: ${p.adsCount} avisos | ARS $${p.spendArs.toLocaleString('es-AR')} | USD $${p.spendUsd.toFixed(2)}`
    );
  }
  console.log(`  * Total consolidado: ${totalAllAds} avisos | USD $${totalAllSpendUsd.toFixed(2)}`);
  console.log(`- Entidades con snapshot: ${entityCombinedMap.size}`);

  return {
    snapshotDate,
    recordsInserted: recordsToInsert.length,
    platformSummary,
    entitySummaryCount: entityCombinedMap.size,
  };
}

async function main() {
  await runDailySnapshot();
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err) => {
    console.error('❌ Error al generar snapshot diario:', err);
    process.exit(1);
  });
}
