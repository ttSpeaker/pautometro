export class UnionFind {
  private parent: Map<string, string> = new Map();
  private rank: Map<string, number> = new Map();

  add(id: string): void {
    if (!this.parent.has(id)) {
      this.parent.set(id, id);
      this.rank.set(id, 0);
    }
  }

  find(id: string): string {
    this.add(id);
    let root = id;
    while (root !== this.parent.get(root)) {
      root = this.parent.get(root)!;
    }

    // Path compression
    let curr = id;
    while (curr !== root) {
      const next = this.parent.get(curr)!;
      this.parent.set(curr, root);
      curr = next;
    }

    return root;
  }

  union(idA: string, idB: string): void {
    const rootA = this.find(idA);
    const rootB = this.find(idB);

    if (rootA === rootB) return;

    const rankA = this.rank.get(rootA) ?? 0;
    const rankB = this.rank.get(rootB) ?? 0;

    if (rankA < rankB) {
      this.parent.set(rootA, rootB);
    } else if (rankA > rankB) {
      this.parent.set(rootB, rootA);
    } else {
      this.parent.set(rootB, rootA);
      this.rank.set(rootA, rankA + 1);
    }
  }

  getClusters(): Map<string, string[]> {
    const clusters = new Map<string, string[]>();
    for (const id of this.parent.keys()) {
      const root = this.find(id);
      const group = clusters.get(root) ?? [];
      group.push(id);
      clusters.set(root, group);
    }
    return clusters;
  }
}

export interface HardClusterInput {
  advertiserId: string;
  bylineNormalized?: string | null | undefined;
  platformId?: string | null | undefined;
  creatives?: Array<{
    creativeHash: string;
    publishedDate: string | Date;
  }> | undefined;
}

export interface ClusterLinkExplanation {
  clusterId: string;
  advertiserIds: string[];
  reason: 'shared_byline' | 'cross_platform_id' | 'shared_creatives' | 'mixed';
  details: string;
}

export function buildHardClusters(advertisers: HardClusterInput[]): {
  uf: UnionFind;
  clusters: Array<{
    rootId: string;
    members: string[];
    reasons: string[];
  }>;
} {
  const uf = new UnionFind();
  const bylineMap = new Map<string, string[]>();
  const platformIdMap = new Map<string, string[]>();
  const creativeMap = new Map<string, Array<{ advertiserId: string; date: number }>>();

  for (const adv of advertisers) {
    uf.add(adv.advertiserId);

    // 1. Index byline
    if (adv.bylineNormalized && adv.bylineNormalized.trim().length > 2) {
      const b = adv.bylineNormalized.trim().toLowerCase();
      const list = bylineMap.get(b) ?? [];
      list.push(adv.advertiserId);
      bylineMap.set(b, list);
    }

    // 2. Index platform id
    if (adv.platformId && adv.platformId.trim().length > 2) {
      const p = adv.platformId.trim();
      const list = platformIdMap.get(p) ?? [];
      list.push(adv.advertiserId);
      platformIdMap.set(p, list);
    }

    // 3. Index creatives
    if (adv.creatives) {
      for (const cr of adv.creatives) {
        if (!cr.creativeHash) continue;
        const d = cr.publishedDate instanceof Date ? cr.publishedDate.getTime() : new Date(cr.publishedDate).getTime();
        const list = creativeMap.get(cr.creativeHash) ?? [];
        list.push({ advertiserId: adv.advertiserId, date: d });
        creativeMap.set(cr.creativeHash, list);
      }
    }
  }

  // Connect advertisers sharing byline
  for (const members of bylineMap.values()) {
    if (members.length > 1) {
      const first = members[0]!;
      for (let i = 1; i < members.length; i++) {
        uf.union(first, members[i]!);
      }
    }
  }

  // Connect advertisers sharing external/platform ID
  for (const members of platformIdMap.values()) {
    if (members.length > 1) {
      const first = members[0]!;
      for (let i = 1; i < members.length; i++) {
        uf.union(first, members[i]!);
      }
    }
  }

  // Connect advertisers sharing identical creatives published within 14 days (14 * 86400000 ms)
  const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
  for (const entries of creativeMap.values()) {
    if (entries.length > 1) {
      for (let i = 0; i < entries.length; i++) {
        for (let j = i + 1; j < entries.length; j++) {
          const a = entries[i]!;
          const b = entries[j]!;
          if (a.advertiserId !== b.advertiserId) {
            const diff = Math.abs(a.date - b.date);
            if (diff <= FOURTEEN_DAYS_MS) {
              uf.union(a.advertiserId, b.advertiserId);
            }
          }
        }
      }
    }
  }

  const rawClusters = uf.getClusters();
  const clusters: Array<{ rootId: string; members: string[]; reasons: string[] }> = [];

  for (const [rootId, members] of rawClusters.entries()) {
    if (members.length > 1) {
      clusters.push({
        rootId,
        members,
        reasons: ['Vínculo por metadatos duros o creatividades compartidas en ventana de 14 días'],
      });
    }
  }

  return { uf, clusters };
}
