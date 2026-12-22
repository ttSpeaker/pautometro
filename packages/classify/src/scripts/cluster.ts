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
import { clusters, clusterMembers } from '@gastos/db/schema';
import { isPlatformBoilerplateText } from '@gastos/shared';
import {
  buildHardClusters,
  buildBehavioralClusters,
  type HardClusterInput,
  type AdvertiserBehaviorInput,
} from '../clustering/index.js';

export async function runClustering(): Promise<{
  hardClustersCount: number;
  behavioralClustersCount: number;
  totalMembersCount: number;
}> {
  const db = getDb();
  console.log('Iniciando motor de clustering (Capa A: Hard Metadata + Capa C: Similitud Coseno)...');

  // 1. CAPA A: Hard Metadata Clustering
  const advRows = (await db.execute(
    sql.raw(`
      SELECT id, platform_id, byline_normalized
      FROM advertisers
    `)
  )) as unknown as Array<{
    id: string;
    platform_id: string;
    byline_normalized: string | null;
  }>;

  const adsWithCreatives = (await db.execute(
    sql.raw(`
      SELECT advertiser_id, creative_hash, coalesce(first_served, created_at) as pub_date,
             body_text, title_text
      FROM raw_ads
      WHERE creative_hash IS NOT NULL
    `)
  )) as unknown as Array<{
    advertiser_id: string;
    creative_hash: string;
    pub_date: string | Date;
    body_text: string | null;
    title_text: string | null;
  }>;

  const creativesByAdv = new Map<string, Array<{ creativeHash: string; publishedDate: string | Date }>>();
  for (const row of adsWithCreatives) {
    const combined = `${row.title_text ?? ''} ${row.body_text ?? ''}`.trim();
    if (
      isPlatformBoilerplateText(combined) ||
      isPlatformBoilerplateText(row.body_text) ||
      isPlatformBoilerplateText(row.title_text)
    ) {
      continue;
    }
    const list = creativesByAdv.get(row.advertiser_id) ?? [];
    list.push({ creativeHash: row.creative_hash, publishedDate: row.pub_date });
    creativesByAdv.set(row.advertiser_id, list);
  }

  const hardInputs: HardClusterInput[] = advRows.map((a) => ({
    advertiserId: a.id,
    platformId: a.platform_id,
    bylineNormalized: a.byline_normalized,
    creatives: creativesByAdv.get(a.id) ?? [],
  }));

  const { clusters: hardClusters } = buildHardClusters(hardInputs);
  let totalMembers = 0;

  for (let i = 0; i < hardClusters.length; i++) {
    const hc = hardClusters[i]!;
    const clusterId = `cluster:hard:${hc.rootId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const clusterName = `Clúster metadatos duros #${String(i + 1).padStart(2, '0')} · ${hc.members.length} cuentas`;

    await db
      .insert(clusters)
      .values({
        id: clusterId,
        name: clusterName,
        description: hc.reasons.join(', '),
      })
      .onConflictDoUpdate({
        target: clusters.id,
        set: {
          name: clusterName,
          description: hc.reasons.join(', '),
          updatedAt: new Date(),
        },
      });

    for (const memberId of hc.members) {
      const memberRecordId = `cm:${clusterId}:${memberId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      await db
        .insert(clusterMembers)
        .values({
          id: memberRecordId,
          clusterId,
          advertiserId: memberId,
          confidence: '1.0000',
          reason: 'shared_byline_or_creatives',
        })
        .onConflictDoUpdate({
          target: clusterMembers.id,
          set: {
            confidence: '1.0000',
            reason: 'shared_byline_or_creatives',
          },
        });
      totalMembers++;
    }
  }

  // 2. CAPA C: Behavioral Clustering
  const behavioralRows = (await db.execute(
    sql.raw(`
      SELECT 
        a.id as advertiser_id,
        a.name as advertiser_name,
        a.is_official,
        c.entity_id,
        c.stance,
        coalesce(r.spend_range_max_usd_historical, 0) as spend_usd
      FROM creative_classifications c
      JOIN raw_ads r ON c.raw_ad_id = r.id
      JOIN advertisers a ON r.advertiser_id = a.id
      WHERE a.is_official = false AND c.entity_id IS NOT NULL
    `)
  )) as unknown as Array<{
    advertiser_id: string;
    advertiser_name: string;
    is_official: boolean;
    entity_id: string;
    stance: string;
    spend_usd: string | number;
  }>;

  const behavioralMap = new Map<string, AdvertiserBehaviorInput>();
  for (const row of behavioralRows) {
    const entry = behavioralMap.get(row.advertiser_id) ?? {
      advertiserId: row.advertiser_id,
      advertiserName: row.advertiser_name,
      isOfficial: row.is_official,
      classifiedAdsCount: 0,
      spendByDimension: {},
      totalSpendUsd: 0,
    };

    const spend = typeof row.spend_usd === 'number' ? row.spend_usd : parseFloat(row.spend_usd || '0');
    const dim = `${row.entity_id}:${row.stance}`;
    entry.spendByDimension[dim] = (entry.spendByDimension[dim] ?? 0) + spend;
    entry.totalSpendUsd += spend;
    entry.classifiedAdsCount += 1;
    behavioralMap.set(row.advertiser_id, entry);
  }

  const behavioralClusters = buildBehavioralClusters(Array.from(behavioralMap.values()), 0.8);

  for (const bc of behavioralClusters) {
    await db
      .insert(clusters)
      .values({
        id: bc.clusterId,
        name: bc.clusterName,
        description: `Predominante: ${bc.predominantTarget} (${bc.predominantStance}) con ${bc.predominantPercentage}% de $${bc.totalSpendUsd} USD`,
        entityId: bc.predominantTarget,
      })
      .onConflictDoUpdate({
        target: clusters.id,
        set: {
          name: bc.clusterName,
          description: `Predominante: ${bc.predominantTarget} (${bc.predominantStance}) con ${bc.predominantPercentage}% de $${bc.totalSpendUsd} USD`,
          entityId: bc.predominantTarget,
          updatedAt: new Date(),
        },
      });

    for (const memberId of bc.advertiserIds) {
      const memberRecordId = `cm:${bc.clusterId}:${memberId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
      await db
        .insert(clusterMembers)
        .values({
          id: memberRecordId,
          clusterId: bc.clusterId,
          advertiserId: memberId,
          confidence: '0.8500',
          reason: 'behavioral_cosine_similarity',
        })
        .onConflictDoUpdate({
          target: clusterMembers.id,
          set: {
            confidence: '0.8500',
            reason: 'behavioral_cosine_similarity',
          },
        });
      totalMembers++;
    }
  }

  console.log(`Clustering finalizado:`);
  console.log(`- Clústeres Capa A (Metadatos duros): ${hardClusters.length}`);
  console.log(`- Clústeres Capa C (Comportamentales): ${behavioralClusters.length}`);
  console.log(`- Total miembros asignados: ${totalMembers}`);

  return {
    hardClustersCount: hardClusters.length,
    behavioralClustersCount: behavioralClusters.length,
    totalMembersCount: totalMembers,
  };
}

async function main() {
  await runClustering();
  process.exit(0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error('Error en ejecución de clustering:', err);
    process.exit(1);
  });
}
