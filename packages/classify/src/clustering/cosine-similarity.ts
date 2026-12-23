import { UnionFind } from './union-find.js';

export interface AdvertiserBehaviorInput {
  advertiserId: string;
  advertiserName: string;
  isOfficial?: boolean | undefined;
  classifiedAdsCount: number;
  spendByDimension: Record<string, number>; // e.g. "javier-milei:against" => 1500, "sergio-massa:for" => 800
  totalSpendUsd: number;
}

export function computeCosineSimilarity(
  vecA: Record<string, number>,
  vecB: Record<string, number>
): number {
  let dotProduct = 0;
  let normASq = 0;
  let normBSq = 0;

  for (const [dim, valA] of Object.entries(vecA)) {
    normASq += valA * valA;
    const valB = vecB[dim];
    if (valB !== undefined) {
      dotProduct += valA * valB;
    }
  }

  for (const valB of Object.values(vecB)) {
    normBSq += valB * valB;
  }

  if (normASq === 0 || normBSq === 0) {
    return 0;
  }

  return dotProduct / (Math.sqrt(normASq) * Math.sqrt(normBSq));
}

export interface BehavioralClusterResult {
  clusterId: string;
  clusterName: string;
  advertiserIds: string[];
  advertisersCount: number;
  predominantTarget: string;
  predominantStance: 'for' | 'against' | 'mixed';
  predominantPercentage: number;
  totalSpendUsd: number;
}

export function buildBehavioralClusters(
  advertisers: AdvertiserBehaviorInput[],
  threshold = 0.8
): BehavioralClusterResult[] {
  // Only non-official advertisers with at least 3 classified ads
  const eligible = advertisers.filter(
    (a) => a.isOfficial !== true && a.classifiedAdsCount >= 3 && a.totalSpendUsd > 0
  );

  const uf = new UnionFind();
  for (const adv of eligible) {
    uf.add(adv.advertiserId);
  }

  // Pairwise cosine similarity comparison
  for (let i = 0; i < eligible.length; i++) {
    for (let j = i + 1; j < eligible.length; j++) {
      const advA = eligible[i]!;
      const advB = eligible[j]!;
      const sim = computeCosineSimilarity(advA.spendByDimension, advB.spendByDimension);
      if (sim >= threshold) {
        uf.union(advA.advertiserId, advB.advertiserId);
      }
    }
  }

  const rawClusters = uf.getClusters();
  const results: BehavioralClusterResult[] = [];
  const advMap = new Map<string, AdvertiserBehaviorInput>(eligible.map((a) => [a.advertiserId, a]));

  let clusterIndex = 1;

  for (const [rootId, memberIds] of rawClusters.entries()) {
    if (memberIds.length < 2) {
      continue;
    }

    const members = memberIds.map((id) => advMap.get(id)).filter(Boolean) as AdvertiserBehaviorInput[];
    const aggregateDimensions: Record<string, number> = {};
    let totalClusterSpend = 0;

    for (const m of members) {
      totalClusterSpend += m.totalSpendUsd;
      for (const [dim, spend] of Object.entries(m.spendByDimension)) {
        aggregateDimensions[dim] = (aggregateDimensions[dim] ?? 0) + spend;
      }
    }

    // Find predominant dimension (e.g. "javier-milei:against")
    let topDim = '';
    let topSpend = 0;
    for (const [dim, spend] of Object.entries(aggregateDimensions)) {
      if (spend > topSpend) {
        topSpend = spend;
        topDim = dim;
      }
    }

    const [targetEntity = 'Desconocido', stance = 'against'] = topDim.split(':');
    const pct = totalClusterSpend > 0 ? Math.round((topSpend / totalClusterSpend) * 100) : 0;

    const stanceLabel = stance === 'against' ? 'en contra de' : stance === 'for' ? 'a favor de' : 'sobre';
    const clusterName = `Bloque coordinado no oficial #${String(clusterIndex).padStart(2, '0')} · ${
      members.length
    } cuentas · ${pct}% del gasto ${stanceLabel} [${targetEntity}]`;

    results.push({
      clusterId: `cluster-behavioral-${rootId}`,
      clusterName,
      advertiserIds: memberIds,
      advertisersCount: members.length,
      predominantTarget: targetEntity,
      predominantStance: stance === 'against' ? 'against' : stance === 'for' ? 'for' : 'mixed',
      predominantPercentage: pct,
      totalSpendUsd: Math.round(totalClusterSpend * 100) / 100,
    });

    clusterIndex++;
  }

  return results;
}
