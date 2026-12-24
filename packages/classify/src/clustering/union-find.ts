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

export function normalizePageName(name?: string | null): string {
  if (!name) return '';
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

export const MAX_HARD_CLUSTER_SIZE = 35;

export const GENERIC_BYLINES = new Set([
  'sin descargo',
  'null',
  'undefined',
  'unknown',
  'facebook',
  'instagram',
  'meta',
]);

export function isGenericByline(byline?: string | null): boolean {
  if (!byline) return true;
  const trimmed = byline.trim().toLowerCase();
  if (trimmed.length < 4) return true;

  const normalized = trimmed
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[.,;:]+$/, '')
    .trim();

  if (normalized.length < 4) return true;

  if (GENERIC_BYLINES.has(trimmed) || GENERIC_BYLINES.has(normalized)) {
    return true;
  }

  return false;
}

export const GENERIC_PLATFORM_DOMAINS = new Set([
  'facebook.com',
  'fb.com',
  'fb.me',
  'instagram.com',
  'wa.me',
  'whatsapp.com',
  'api.whatsapp.com',
  'linktr.ee',
  'bit.ly',
  'youtube.com',
  'youtu.be',
  't.me',
  'x.com',
  'twitter.com',
  'google.com',
]);

export function extractNormalizedDomain(raw?: string | null): string | null {
  if (!raw) return null;
  let str = raw.trim().toLowerCase();
  if (!str) return null;

  if (!/^https?:\/\//i.test(str)) {
    str = `http://${str}`;
  }

  try {
    const parsed = new URL(str);
    let hostname = parsed.hostname.toLowerCase();
    if (hostname.startsWith('www.')) {
      hostname = hostname.slice(4);
    }
    return hostname || null;
  } catch {
    const clean = raw.trim().toLowerCase().split('/')[0]?.replace(/^www\./, '') ?? '';
    return clean || null;
  }
}

export function isGenericPlatformDomain(domainOrUrl?: string | null): boolean {
  const domain = extractNormalizedDomain(domainOrUrl);
  if (!domain) return true;

  if (GENERIC_PLATFORM_DOMAINS.has(domain)) {
    return true;
  }

  for (const gen of GENERIC_PLATFORM_DOMAINS) {
    if (domain === gen || domain.endsWith(`.${gen}`)) {
      return true;
    }
  }

  return false;
}

export interface HardClusterInput {
  advertiserId: string;
  name?: string | null | undefined;
  spendUsd?: number | undefined;
  spendArs?: number | undefined;
  bylineNormalized?: string | null | undefined;
  platformId?: string | null | undefined;
  linkDomains?: string[] | undefined;
  domains?: string[] | undefined;
  linkCaption?: string | null | undefined;
  creatives?: Array<{
    creativeHash: string;
    publishedDate: string | Date;
  }> | undefined;
}

export interface ClusterLinkExplanation {
  clusterId: string;
  advertiserIds: string[];
  reason: 'shared_byline' | 'cross_platform_id' | 'shared_creatives' | 'shared_domain' | 'mixed';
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
  const advById = new Map<string, HardClusterInput>(advertisers.map((a) => [a.advertiserId, a]));
  const bylineMap = new Map<string, string[]>();
  const platformIdMap = new Map<string, string[]>();
  const domainMap = new Map<string, string[]>();
  const creativeMap = new Map<string, Array<{ advertiserId: string; date: number }>>();

  function canUnion(idA: string, idB: string): boolean {
    const advA = advById.get(idA);
    const advB = advById.get(idB);
    if (!advA || !advB) return true;

    const normA = normalizePageName(advA.name);
    const normB = normalizePageName(advB.name);

    // Evitar agrupar dos cuentas cuando ambas tengan exactamente el mismo nombre normalizado y gasto 0 en una de ellas
    if (normA.length > 0 && normB.length > 0 && normA === normB) {
      const spendA = (advA.spendUsd ?? 0) + (advA.spendArs ?? 0);
      const spendB = (advB.spendUsd ?? 0) + (advB.spendArs ?? 0);
      if (spendA <= 0 || spendB <= 0) {
        return false;
      }
    }
    return true;
  }

  for (const adv of advertisers) {
    uf.add(adv.advertiserId);

    // 1. Index byline (ignorar nulos, vacíos, menores a 4 caracteres o placeholders genéricos)
    if (adv.bylineNormalized && !isGenericByline(adv.bylineNormalized)) {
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

    // 4. Index link domains / link captions / URLs (ignorando dominios genéricos de plataformas)
    const rawDomains: string[] = [
      ...(adv.linkDomains ?? []),
      ...(adv.domains ?? []),
      ...(adv.linkCaption ? [adv.linkCaption] : []),
    ];
    for (const raw of rawDomains) {
      if (!raw) continue;
      const domain = extractNormalizedDomain(raw);
      if (domain && !isGenericPlatformDomain(domain)) {
        const list = domainMap.get(domain) ?? [];
        if (!list.includes(adv.advertiserId)) {
          list.push(adv.advertiserId);
        }
        domainMap.set(domain, list);
      }
    }
  }

  // Connect advertisers sharing byline
  for (const members of bylineMap.values()) {
    if (members.length > 1) {
      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          if (canUnion(members[i]!, members[j]!)) {
            uf.union(members[i]!, members[j]!);
          }
        }
      }
    }
  }

  // Connect advertisers sharing external/platform ID
  for (const members of platformIdMap.values()) {
    if (members.length > 1) {
      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          if (canUnion(members[i]!, members[j]!)) {
            uf.union(members[i]!, members[j]!);
          }
        }
      }
    }
  }

  // Connect advertisers sharing non-generic link domains
  for (const members of domainMap.values()) {
    if (members.length > 1) {
      for (let i = 0; i < members.length; i++) {
        for (let j = i + 1; j < members.length; j++) {
          if (canUnion(members[i]!, members[j]!)) {
            uf.union(members[i]!, members[j]!);
          }
        }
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
            if (diff <= FOURTEEN_DAYS_MS && canUnion(a.advertiserId, b.advertiserId)) {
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
    // Guarda de sanidad en Capa A: descartar automáticamente cualquier grupo de > 35 cuentas
    if (members.length > 1 && members.length <= MAX_HARD_CLUSTER_SIZE) {
      const memberAdvs = members.map((m) => advById.get(m)).filter(Boolean) as HardClusterInput[];
      const names = memberAdvs.map((m) => normalizePageName(m.name)).filter((n) => n.length > 0);
      const uniqueNames = new Set(names);

      // Evitar agrupar en Capa A dos cuentas cuando el grupo completo tenga exactamente el mismo name normalizado
      // (cuentas homónimas de la misma página)
      if (names.length >= 2 && uniqueNames.size === 1) {
        continue;
      }

      const reasons = ['Vínculo por metadatos duros o creatividades compartidas en ventana de 14 días'];
      const hasHomonyms = uniqueNames.size < names.length;
      if (hasHomonyms) {
        reasons.push('Cuentas homónimas de la misma página');
      }

      clusters.push({
        rootId,
        members,
        reasons,
      });
    }
  }

  return { uf, clusters };
}

export interface HardClusterEvidence {
  /** Financiadores declarados por al menos dos miembros. */
  sharedBylines: string[];
  /** Textos idénticos publicados por al menos dos miembros con hasta 14 días de diferencia. */
  sharedTexts: number;
}

/** Evidencia observable que une a los miembros de una red, para mostrarla junto a su nombre. */
export function describeHardClusterEvidence(members: HardClusterInput[]): HardClusterEvidence {
  const bylines = new Map<string, Set<string>>();
  const texts = new Map<string, Array<{ advertiserId: string; date: number }>>();

  for (const m of members) {
    if (m.bylineNormalized && !isGenericByline(m.bylineNormalized)) {
      const key = m.bylineNormalized.trim().toLowerCase();
      bylines.set(key, (bylines.get(key) ?? new Set<string>()).add(m.advertiserId));
    }
    for (const cr of m.creatives ?? []) {
      const list = texts.get(cr.creativeHash) ?? [];
      list.push({ advertiserId: m.advertiserId, date: new Date(cr.publishedDate).getTime() });
      texts.set(cr.creativeHash, list);
    }
  }

  const windowMs = 14 * 24 * 60 * 60 * 1000;
  const isShared = (entries: Array<{ advertiserId: string; date: number }>) =>
    entries.some((a, i) =>
      entries.slice(i + 1).some((b) => a.advertiserId !== b.advertiserId && Math.abs(a.date - b.date) <= windowMs)
    );

  return {
    sharedBylines: Array.from(bylines).filter(([, ids]) => ids.size > 1).map(([b]) => b),
    sharedTexts: Array.from(texts.values()).filter(isShared).length,
  };
}

export function formatHardClusterEvidence(e: HardClusterEvidence): string {
  const parts: string[] = [];
  if (e.sharedBylines.length > 0) {
    parts.push(`mismo financiador declarado (${e.sharedBylines.join('; ')})`);
  }
  if (e.sharedTexts > 0) {
    parts.push(
      e.sharedTexts === 1
        ? '1 texto idéntico publicado con hasta 14 días de diferencia'
        : `${e.sharedTexts} textos idénticos publicados con hasta 14 días de diferencia`
    );
  }
  return parts.join(' y ');
}
