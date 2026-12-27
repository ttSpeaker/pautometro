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
import { loadEntitiesJson, normalizeByline, publishedAdsSql } from '@gastos/shared';
import {
  buildHardClusters,
  buildBehavioralClusters,
  describeHardClusterEvidence,
  formatHardClusterEvidence,
  MAX_HARD_CLUSTER_SIZE,
  type HardClusterInput,
  type AdvertiserBehaviorInput,
} from '../clustering/index.js';

export function getCanonicalClusterKey(advertiserIds: string[]): string {
  return advertiserIds.slice().sort().join(',');
}

export interface ClusterRecordToSave {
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

export function deduplicateClustersByMembers<T extends { members: string[] }>(
  clustersList: T[],
  seenKeys = new Set<string>()
): T[] {
  const result: T[] = [];
  for (const c of clustersList) {
    const key = getCanonicalClusterKey(c.members);
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      result.push(c);
    }
  }
  return result;
}

export function sortHardClustersBySpend<T extends { members: string[] }>(
  clustersList: T[],
  spendMap: Map<string, number>
): Array<T & { totalSpendUsd: number }> {
  return clustersList
    .map((c) => ({
      ...c,
      totalSpendUsd: c.members.reduce((sum, m) => sum + (spendMap.get(m) ?? 0), 0),
    }))
    .sort((a, b) => b.totalSpendUsd - a.totalSpendUsd);
}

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
      SELECT id, platform_id, name, byline, coalesce(spend_ars, 0) as spend_ars, coalesce(spend_usd, 0) as spend_usd
      FROM advertisers
      WHERE EXISTS (SELECT 1 FROM raw_ads r WHERE r.advertiser_id = advertisers.id AND ${publishedAdsSql('r')})
    `)
  )) as unknown as Array<{
    id: string;
    platform_id: string;
    name: string | null;
    byline: string | null;
    spend_ars: string | number;
    spend_usd: string | number;
  }>;

  const adsWithCreatives = (await db.execute(
    sql.raw(`
      SELECT advertiser_id, creative_hash, coalesce(first_served, created_at) as pub_date
      FROM raw_ads
      WHERE creative_hash IS NOT NULL
        AND ${publishedAdsSql('raw_ads')}
        AND (body_text IS NULL OR (
          body_text NOT ILIKE '%without%disclaimer%'
          AND body_text NOT ILIKE '%sin%descargo%'
          AND body_text NOT ILIKE '%account or page we later disabled%'
          AND body_text NOT ILIKE '%follow our advertising standards%'
        ))
        AND (title_text IS NULL OR (
          title_text NOT ILIKE '%instagram photos and videos%'
          AND title_text NOT ILIKE '%fotos y videos de instagram%'
        ))
    `)
  )) as unknown as Array<{
    advertiser_id: string;
    creative_hash: string;
    pub_date: string | Date;
  }>;

  const creativesByAdv = new Map<string, Array<{ creativeHash: string; publishedDate: string | Date }>>();

  for (const row of adsWithCreatives) {
    const list = creativesByAdv.get(row.advertiser_id) ?? [];
    list.push({ creativeHash: row.creative_hash, publishedDate: row.pub_date });
    creativesByAdv.set(row.advertiser_id, list);
  }

  const hardInputs: HardClusterInput[] = advRows.map((a) => ({
    advertiserId: a.id,
    platformId: a.platform_id,
    name: a.name,
    bylineNormalized: normalizeByline(a.byline),
    spendArs: typeof a.spend_ars === 'number' ? a.spend_ars : parseFloat(String(a.spend_ars || '0')),
    spendUsd: typeof a.spend_usd === 'number' ? a.spend_usd : parseFloat(String(a.spend_usd || '0')),
    creatives: creativesByAdv.get(a.id) ?? [],
  }));

  const hardInputById = new Map(hardInputs.map((h) => [h.advertiserId, h]));
  const { clusters: hardClusters } = buildHardClusters(hardInputs);

  // 2. CAPA C: Behavioral Clustering (proyecta únicamente advertiser_id, entity_id, stance, objective, spend)
  const behavioralRows = (await db.execute(
    sql.raw(`
      SELECT 
        a.id as advertiser_id,
        a.name as advertiser_name,
        a.is_official,
        c.entity_id,
        c.stance,
        c.topic as objective,
        coalesce(r.creative_hash, r.id) as text_key,
        coalesce(r.spend_range_max_usd_historical, 0) as spend_usd
      FROM creative_classifications c
      JOIN raw_ads r ON c.raw_ad_id = r.id
      JOIN advertisers a ON r.advertiser_id = a.id
      WHERE a.is_official = false AND c.entity_id IS NOT NULL
        AND c.stance IN ('for', 'against')
        AND ${publishedAdsSql('r')}
        AND coalesce(r.body_text, '') NOT ILIKE '%account or page we later disabled%'
        AND coalesce(r.body_text, '') NOT ILIKE '%follow our advertising standards%'
    `)
  )) as unknown as Array<{
    advertiser_id: string;
    advertiser_name: string;
    is_official: boolean;
    entity_id: string;
    stance: string;
    objective: string | null;
    text_key: string;
    spend_usd: string | number;
  }>;

  const behavioralMap = new Map<string, AdvertiserBehaviorInput>();
  // El mínimo de avisos se cuenta por texto distinto: repetir un aviso no suma evidencia
  const seenTexts = new Set<string>();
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
    const textKey = `${row.advertiser_id}|${row.text_key}`;
    if (!seenTexts.has(textKey)) {
      seenTexts.add(textKey);
      entry.classifiedAdsCount += 1;
    }
    behavioralMap.set(row.advertiser_id, entry);
  }

  const behavioralClusters = buildBehavioralClusters(Array.from(behavioralMap.values()), 0.8);

  // 3. Deduplicar en memoria tanto Capa A como Capa C por la clave canónica de sus advertiser_ids ordenados
  const seenAdvertiserSets = new Set<string>();
  const clustersToSave: ClusterRecordToSave[] = [];

  const advSpendUsdMap = new Map<string, number>(
    advRows.map((a) => [
      a.id,
      typeof a.spend_usd === 'number' ? a.spend_usd : parseFloat(String(a.spend_usd || '0')),
    ])
  );

  const eligibleHardClusters = hardClusters.filter(
    (hc) => hc.members.length <= MAX_HARD_CLUSTER_SIZE
  );
  const sortedHardClusters = sortHardClustersBySpend(eligibleHardClusters, advSpendUsdMap);

  for (const hc of sortedHardClusters) {
    const sortedKey = getCanonicalClusterKey(hc.members);
    if (seenAdvertiserSets.has(sortedKey)) {
      continue;
    }
    seenAdvertiserSets.add(sortedKey);

    const clusterId = `cluster:hard:${hc.rootId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const clusterName = `Red por vínculo directo #${String(clustersToSave.length + 1).padStart(2, '0')} · ${hc.members.length} cuentas`;

    clustersToSave.push({
      id: clusterId,
      name: clusterName,
      description: formatHardClusterEvidence(
        describeHardClusterEvidence(hc.members.flatMap((m) => hardInputById.get(m) ?? []))
      ),
      entityId: null,
      members: hc.members.map((m) => ({
        advertiserId: m,
        confidence: '1.0000',
        reason: 'shared_byline_or_creatives',
      })),
    });
  }

  for (const bc of behavioralClusters) {
    const sortedKey = getCanonicalClusterKey(bc.advertiserIds);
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

  // 4. Limpieza atómica y persistencia de clústeres recalculados dentro de una transacción
  let totalMembers = 0;
  let savedHard = 0;
  let savedBehavioral = 0;

  await db.transaction(async (tx) => {
    // Ejecutar DELETE FROM clusters para eliminar clústeres previos y miembros en cascada
    await tx.execute(sql.raw('DELETE FROM cluster_members;'));
    await tx.execute(sql.raw('DELETE FROM clusters;'));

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
