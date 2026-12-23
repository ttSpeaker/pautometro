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
import { isPlatformBoilerplateText, loadEntitiesJson } from '@gastos/shared';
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

  let entityMap = new Map<string, string>();
  try {
    const entities = loadEntitiesJson();
    entityMap = new Map(entities.map((e) => [e.id, e.name]));
  } catch {
    // Continuar si no se encuentra entities.json
  }

  // 1. CAPA A: Hard Metadata Clustering
  const advRows = (await db.execute(
    sql.raw(`
      SELECT id, platform_id, name, byline_normalized, coalesce(spend_ars, 0) as spend_ars, coalesce(spend_usd, 0) as spend_usd
      FROM advertisers
    `)
  )) as unknown as Array<{
    id: string;
    platform_id: string;
    name: string | null;
    byline_normalized: string | null;
    spend_ars: string | number;
    spend_usd: string | number;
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
    name: a.name,
    bylineNormalized: a.byline_normalized,
    spendArs: typeof a.spend_ars === 'number' ? a.spend_ars : parseFloat(String(a.spend_ars || '0')),
    spendUsd: typeof a.spend_usd === 'number' ? a.spend_usd : parseFloat(String(a.spend_usd || '0')),
    creatives: creativesByAdv.get(a.id) ?? [],
  }));

  const { clusters: hardClusters } = buildHardClusters(hardInputs);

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

  // 3. Deduplicar clústeres que tengan exactamente el mismo set de advertiser_ids ordenados
  interface ClusterRecordToSave {
    id: string;
    name: string;
    description: string;
    entityId: string | null;
    members: Array<{
      advertiserId: string;
      confidence: string;
      reason: string;
    }>;
  }

  const seenAdvertiserSets = new Set<string>();
  const clustersToSave: ClusterRecordToSave[] = [];

  for (let i = 0; i < hardClusters.length; i++) {
    const hc = hardClusters[i]!;
    const sortedKey = [...hc.members].sort().join('|');
    if (seenAdvertiserSets.has(sortedKey)) {
      continue;
    }
    seenAdvertiserSets.add(sortedKey);

    const clusterId = `cluster:hard:${hc.rootId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const clusterName = `Clúster metadatos duros #${String(clustersToSave.length + 1).padStart(2, '0')} · ${hc.members.length} cuentas`;

    clustersToSave.push({
      id: clusterId,
      name: clusterName,
      description: hc.reasons.join(', '),
      entityId: null,
      members: hc.members.map((m) => ({
        advertiserId: m,
        confidence: '1.0000',
        reason: 'shared_byline_or_creatives',
      })),
    });
  }

  for (const bc of behavioralClusters) {
    const sortedKey = [...bc.advertiserIds].sort().join('|');
    if (seenAdvertiserSets.has(sortedKey)) {
      continue;
    }
    seenAdvertiserSets.add(sortedKey);

    const readableTarget = entityMap.get(bc.predominantTarget) ?? bc.predominantTarget;
    const updatedClusterName = bc.clusterName.replace(`[${bc.predominantTarget}]`, readableTarget);

    clustersToSave.push({
      id: bc.clusterId,
      name: updatedClusterName,
      description: `Predominante: ${readableTarget} (${bc.predominantStance}) con ${bc.predominantPercentage}% de $${bc.totalSpendUsd} USD`,
      entityId: bc.predominantTarget,
      members: bc.advertiserIds.map((m) => ({
        advertiserId: m,
        confidence: '0.8500',
        reason: 'behavioral_cosine_similarity',
      })),
    });
  }

  // 4. Reemplazar clústeres previos de la corrida dentro de una transacción
  let totalMembers = 0;
  let savedHard = 0;
  let savedBehavioral = 0;

  await db.transaction(async (tx) => {
    await tx.delete(clusterMembers);
    await tx.delete(clusters);

    for (const c of clustersToSave) {
      await tx.insert(clusters).values({
        id: c.id,
        name: c.name,
        description: c.description,
        entityId: c.entityId,
      });

      for (const m of c.members) {
        const memberRecordId = `cm:${c.id}:${m.advertiserId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        await tx.insert(clusterMembers).values({
          id: memberRecordId,
          clusterId: c.id,
          advertiserId: m.advertiserId,
          confidence: m.confidence,
          reason: m.reason,
        });
        totalMembers++;
      }

      if (c.id.startsWith('cluster:hard:')) {
        savedHard++;
      } else {
        savedBehavioral++;
      }
    }
  });

  console.log(`Clustering finalizado:`);
  console.log(`- Clústeres Capa A (Metadatos duros): ${savedHard}`);
  console.log(`- Clústeres Capa C (Comportamentales): ${savedBehavioral}`);
  console.log(`- Total miembros asignados: ${totalMembers}`);

  return {
    hardClustersCount: savedHard,
    behavioralClustersCount: savedBehavioral,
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
