import fs from 'node:fs/promises';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { getDb, schema } from '@gastos/db';
import {
  OverviewSchema,
  OverviewData,
  ProvincesSchema,
  ProvincesData,
  ClustersSchema,
  ClustersData,
  MetaStatsSchema,
  MetaStatsData,
  EntityDetailSchema,
  EntityDetailData,
  loadEntitiesJson,
  type TopAdvertiser,
  type EntityData,
  FUNDER_KINDS,
  type FunderKind,
  type FunderSpend,
  type SpendRangeValues,
  type ThirdPartyActor,
  type TimeWindowStats,
  type WindowDataSet,
  type ProvinceData,
  isPlatformBoilerplateText,
  publishedAdsSql,
  WeeklySchema,
  type WeeklyGroup,
  AccountKindsFileSchema,
  GoogleShownFileSchema,
  type AccountKindsFile,
  type OutsideKind,
} from '@gastos/shared';
import {
  ACCOUNT_PAGE_MIN_USD,
  ACCOUNT_TOP_ADS,
  buildAccounts,
  findAccountProblems,
  type AccountAdRow,
  type AccountFunderRow,
  type AccountMonthRow,
} from './account-builder.js';
import { buildStanceGroups } from './stance-groups.js';
import { buildWeekly, completeWeeks, isPublicBody, weeksBetween, type IssueReading, type WeeklyAdRow, type WeeklyGroupRow, type WeeklyKindRow } from './weekly-builder.js';

const REPO_ROOT = process.cwd().includes('packages/build-data')
  ? path.resolve(process.cwd(), '../..')
  : process.cwd();

const GENERATED_DIR = path.resolve(REPO_ROOT, 'data/generated');
const ENTITIES_JSON_PATH = path.resolve(REPO_ROOT, 'data/entities.json');
const PERIODS_JSON_PATH = path.resolve(REPO_ROOT, 'data/periodos.json');
const ISSUES_JSON_PATH = path.resolve(REPO_ROOT, 'data/asuntos.json');
const ACCOUNT_KINDS_JSON_PATH = path.resolve(REPO_ROOT, 'data/tipos-de-cuenta.json');
const GOOGLE_SHOWN_JSON_PATH = path.resolve(REPO_ROOT, 'data/avisos-google.json');
async function ensureDir(dir: string) {
  try {
    await fs.mkdir(dir, { recursive: true });
  } catch {
    // ignore
  }
}

type RawEntity = EntityData;

const PROVINCE_NAMES: Record<string, string> = {
  'AR-C': 'Ciudad Autónoma de Buenos Aires',
  'AR-B': 'Buenos Aires',
  'AR-K': 'Catamarca',
  'AR-H': 'Chaco',
  'AR-U': 'Chubut',
  'AR-X': 'Córdoba',
  'AR-W': 'Corrientes',
  'AR-E': 'Entre Ríos',
  'AR-P': 'Formosa',
  'AR-Y': 'Jujuy',
  'AR-L': 'La Pampa',
  'AR-F': 'La Rioja',
  'AR-M': 'Mendoza',
  'AR-N': 'Misiones',
  'AR-Q': 'Neuquén',
  'AR-R': 'Río Negro',
  'AR-A': 'Salta',
  'AR-J': 'San Juan',
  'AR-D': 'San Luis',
  'AR-Z': 'Santa Cruz',
  'AR-S': 'Santa Fe',
  'AR-G': 'Santiago del Estero',
  'AR-V': 'Tierra del Fuego, Antártida e Islas del Atlántico Sur',
  'AR-T': 'Tucumán',
};

/**
 * Etiquetas con las que cada plataforma nombra a las jurisdicciones en `geo_targeting_included`.
 * Google llama "Buenos Aires" a la CABA; Meta usa ese nombre para la provincia.
 */
export const PLATFORM_PROVINCE_LABELS: Record<'google' | 'meta', Record<string, string>> = {
  google: {
    'Buenos Aires': 'AR-C',
    'Buenos Aires Province': 'AR-B',
    'Catamarca Province': 'AR-K',
    'Chaco Province': 'AR-H',
    'Chubut Province': 'AR-U',
    'Cordoba Province': 'AR-X',
    'Corrientes Province': 'AR-W',
    'Entre Rios Province': 'AR-E',
    'Formosa Province': 'AR-P',
    'Jujuy Province': 'AR-Y',
    'La Pampa Province': 'AR-L',
    'La Rioja Province': 'AR-F',
    'Mendoza Province': 'AR-M',
    'Misiones Province': 'AR-N',
    'Neuquen Province': 'AR-Q',
    'Rio Negro Province': 'AR-R',
    'Salta Province': 'AR-A',
    'San Juan Province': 'AR-J',
    'San Luis Province': 'AR-D',
    'Santa Cruz Province': 'AR-Z',
    'Santa Fe Province': 'AR-S',
    'Santiago del Estero Province': 'AR-G',
    'Tierra del Fuego Province': 'AR-V',
    'Tucuman Province': 'AR-T',
  },
  meta: {
    'Ciudad Autónoma de Buenos Aires': 'AR-C',
    'Buenos Aires': 'AR-B',
    Catamarca: 'AR-K',
    Chaco: 'AR-H',
    Chubut: 'AR-U',
    'Córdoba': 'AR-X',
    Corrientes: 'AR-W',
    'Entre Rios': 'AR-E',
    Formosa: 'AR-P',
    Jujuy: 'AR-Y',
    'La Pampa': 'AR-L',
    'La Rioja': 'AR-F',
    Mendoza: 'AR-M',
    Misiones: 'AR-N',
    'Neuquén': 'AR-Q',
    'Río Negro': 'AR-R',
    Salta: 'AR-A',
    'San Juan': 'AR-J',
    'San Luis': 'AR-D',
    'Santa Cruz': 'AR-Z',
    'Santa Fe': 'AR-S',
    'Santiago del Estero': 'AR-G',
    'Tierra del Fuego': 'AR-V',
    Tucuman: 'AR-T',
  },
};

export interface SpendTotals {
  ars_min: number;
  ars_max: number;
  usd_min: number;
  usd_max: number;
}

export interface ProvinceSpendRow extends SpendTotals {
  /** null: avisos sin provincia argentina declarada. */
  province_id: string | null;
  window_days: number | null;
}

export interface AdvertiserWindowSpend extends SpendTotals {
  ad_count: number;
}

function toSpendFields(t: SpendTotals) {
  return {
    spend_ars_min: Math.round(t.ars_min),
    spend_ars_max: Math.round(t.ars_max),
    spend_ars_midpoint: Math.round((t.ars_min + t.ars_max) / 2),
    spend_usd_min: Math.round(t.usd_min),
    spend_usd_max: Math.round(t.usd_max),
    spend_usd_midpoint: Math.round((t.usd_min + t.usd_max) / 2),
  };
}

/** Un aviso sin tope informado usa el mínimo como máximo. */
function adSpend(ad: {
  spendRangeMinArs: string | null;
  spendRangeMaxArs: string | null;
  spendRangeMinUsdHistorical: string | null;
  spendRangeMaxUsdHistorical: string | null;
}): SpendTotals {
  const ars_min = parseFloat(ad.spendRangeMinArs || '0');
  const usd_min = parseFloat(ad.spendRangeMinUsdHistorical || '0');
  return {
    ars_min,
    ars_max: parseFloat(ad.spendRangeMaxArs || String(ars_min)),
    usd_min,
    usd_max: parseFloat(ad.spendRangeMaxUsdHistorical || String(usd_min)),
  };
}

const NO_SPEND: SpendTotals = { ars_min: 0, ars_max: 0, usd_min: 0, usd_max: 0 };

/** Arma el ranking de las 24 jurisdicciones y el gasto sin provincia declarada para una ventana. */
export function computeProvinceSpend(rows: ProvinceSpendRow[], windowDays: number | null) {
  const byProvince = new Map(
    rows.filter((r) => r.window_days === windowDays).map((r) => [r.province_id, r])
  );
  const provinces: ProvinceData[] = Object.entries(PROVINCE_NAMES)
    .map(([province_id, name]) => ({
      province_id,
      name,
      ...toSpendFields(byProvince.get(province_id) ?? NO_SPEND),
      top_advertisers: [],
    }))
    .sort((a, b) => b.spend_usd_midpoint - a.spend_usd_midpoint);
  return { provinces, unallocated: toSpendFields(byProvince.get(null) ?? NO_SPEND) };
}

/** Misma entidad, o entidades unidas por un espacio en común (padre directo). */
export function isSamePoliticalSpace(
  a: string,
  b: string,
  parentOf: (id: string) => string | null | undefined
): boolean {
  return (parentOf(a) ?? a) === (parentOf(b) ?? b);
}

type EntityLinks = { parent_entity_id?: string | null | undefined; governs_entity_id?: string | undefined };

/** Pauta de terceros: ni del propio actor, ni de su espacio, ni del gobierno que encabeza. */
export function isThirdPartySpend(
  advertiserEntityId: string | null | undefined,
  targetId: string,
  linksOf: (id: string) => EntityLinks | undefined
): boolean {
  if (!advertiserEntityId) return true;
  const government = (id: string) => linksOf(id)?.governs_entity_id ?? id;
  return (
    government(advertiserEntityId) !== government(targetId) &&
    !isSamePoliticalSpace(advertiserEntityId, targetId, (id) => linksOf(id)?.parent_entity_id)
  );
}

export interface ThirdPartyAd extends SpendTotals {
  entity_id: string;
  advertiser_entity_id: string | null;
  stance: string | null;
  /** Efecto de la noticia sobre el actor, cuando el anunciante no toma postura. */
  focus?: NeutralFocus | null;
}

const NEUTRAL_FOCUS = ['favourable', 'unfavourable', 'other'] as const;
export type NeutralFocus = (typeof NEUTRAL_FOCUS)[number];

/** Lee el enfoque guardado para un actor en `metadata.targets`. */
export function readNeutralFocus(metadata: unknown, entityId: string): NeutralFocus | null {
  const targets = (metadata as { targets?: unknown } | null)?.targets;
  if (!Array.isArray(targets)) return null;
  const target = (targets as Array<{ entity_id?: string; stance?: string; focus?: { value?: string } }>).find(
    (t) => t.entity_id === entityId && t.stance === 'neutral'
  );
  return NEUTRAL_FOCUS.find((f) => f === target?.focus?.value) ?? null;
}

/** Suma la pauta de terceros por actor y postura; ordena por el total de las tres posturas. */
export function computeThirdPartyActors(
  ads: ThirdPartyAd[],
  entities: Map<string, EntityLinks & { name: string }>
): ThirdPartyActor[] {
  const governorOf = new Map<string, string>();
  for (const [id, e] of entities) if (e.governs_entity_id) governorOf.set(e.governs_entity_id, id);

  const newStance = () => ({ ...NO_SPEND, ad_count: 0 });
  type Bucket = 'against' | 'for' | 'neutral' | NeutralFocus | 'unread';
  const rows = new Map<string, Record<Bucket, SpendTotals & { ad_count: number }>>();
  for (const ad of ads) {
    if (!isThirdPartySpend(ad.advertiser_entity_id, ad.entity_id, (id) => entities.get(id))) continue;
    const key = entities.get(ad.entity_id)?.governs_entity_id ?? ad.entity_id;
    const row = rows.get(key) ?? {
      against: newStance(),
      for: newStance(),
      neutral: newStance(),
      favourable: newStance(),
      unfavourable: newStance(),
      other: newStance(),
      unread: newStance(),
    };
    const buckets: Bucket[] =
      ad.stance === 'for' || ad.stance === 'against' ? [ad.stance] : ['neutral', ad.focus ?? 'unread'];
    for (const name of buckets) {
      const bucket = row[name];
      bucket.ars_min += ad.ars_min;
      bucket.ars_max += ad.ars_max;
      bucket.usd_min += ad.usd_min;
      bucket.usd_max += ad.usd_max;
      bucket.ad_count += 1;
    }
    rows.set(key, row);
  }

  const total = (r: ThirdPartyActor) => r.against.usd_midpoint + r.for.usd_midpoint + r.neutral.usd_midpoint;
  return Array.from(rows, ([id, row]) => {
    const governor = governorOf.get(id);
    const members = [...(governor ? [governor] : []), id].map((m) => ({
      entity_id: m,
      name: entities.get(m)?.name ?? m,
    }));
    const finish = (b: SpendTotals & { ad_count: number }) => ({ ...toRangeValues(b), ad_count: b.ad_count });
    return {
      id,
      name: members.map((m) => m.name).join(' y '),
      members,
      against: finish(row.against),
      for: finish(row.for),
      neutral: finish(row.neutral),
      neutral_focus: {
        favourable: finish(row.favourable),
        unfavourable: finish(row.unfavourable),
        other: finish(row.other),
        unread: finish(row.unread),
      },
    };
  }).sort((a, b) => total(b) - total(a));
}

export function toRangeValues(t: SpendTotals): SpendRangeValues {
  return {
    ars_min: Math.round(t.ars_min),
    ars_max: Math.round(t.ars_max),
    ars_midpoint: Math.round((t.ars_min + t.ars_max) / 2),
    usd_min: Math.round(t.usd_min),
    usd_max: Math.round(t.usd_max),
    usd_midpoint: Math.round((t.usd_min + t.usd_max) / 2),
  };
}

export interface ClassificationCoverage {
  classified_ads: number;
  total_ads: number;
  classified_usd: number;
  meta_usd: number;
  total_usd: number;
}

const WINDOW_KEYS = ['7d', '30d', '90d', 'all'] as const;

/**
 * Frena la publicación si las cifras se contradicen. Devuelve los problemas encontrados;
 * con al menos uno, el build falla y el sitio conserva la versión anterior.
 */
export function findPublishProblems(input: {
  windows: Record<(typeof WINDOW_KEYS)[number], TimeWindowStats>;
  provinces: Record<(typeof WINDOW_KEYS)[number], ReturnType<typeof computeProvinceSpend>>;
  coverage: Record<(typeof WINDOW_KEYS)[number], ClassificationCoverage>;
}): string[] {
  const problems: string[] = [];
  let previous = 0;
  for (const key of WINDOW_KEYS) {
    const w = input.windows[key];
    if (!(w.spend_usd_min <= w.spend_usd_midpoint && w.spend_usd_midpoint <= w.spend_usd_max)) {
      problems.push(`${key}: el punto medio está fuera del rango oficial`);
    }
    if (w.unverified_spend_usd_midpoint > w.spend_usd_midpoint) {
      problems.push(`${key}: el gasto sin verificar supera al total`);
    }
    if (w.spend_usd_midpoint < previous) {
      problems.push(`${key}: el total es menor que el de un período más corto`);
    }
    previous = w.spend_usd_midpoint;

    const p = input.provinces[key];
    const territorial = p.provinces.reduce((acc, x) => acc + x.spend_usd_midpoint, 0) + p.unallocated.spend_usd_midpoint;
    // 1% de tolerancia más el redondeo de las 25 filas
    if (Math.abs(territorial - w.spend_usd_midpoint) > w.spend_usd_midpoint * 0.01 + 25) {
      problems.push(`${key}: provincias más no asignado suman USD ${territorial} y el total es USD ${w.spend_usd_midpoint}`);
    }

    const c = input.coverage[key];
    if (c.classified_ads > c.total_ads || c.classified_usd > c.total_usd + 1) {
      problems.push(`${key}: lo clasificado supera al total`);
    }
  }
  if (input.windows.all.total_ads === 0) problems.push('la base no devolvió avisos');
  return problems;
}

/**
 * Gasto de un anunciante en una ventana (null = histórico): suma de los rangos de sus avisos
 * iniciados en el período. Sin avisos devuelve null.
 */
export function getAdvertiserSpend(
  advertiserId: string,
  windowDays: number | null,
  windowSpend: Map<string, AdvertiserWindowSpend>
) {
  const t = windowSpend.get(`${advertiserId}|${windowDays}`);
  if (!t) return null;
  return {
    minArs: t.ars_min,
    maxArs: t.ars_max,
    ars: (t.ars_min + t.ars_max) / 2,
    minUsd: t.usd_min,
    maxUsd: t.usd_max,
    usd: (t.usd_min + t.usd_max) / 2,
    adCount: t.ad_count,
  };
}

export function getTransparencyUrl(platform: string, externalId: string): string {
  if (platform === 'meta') {
    return `https://www.facebook.com/ads/library/?active_status=all&ad_type=political_and_issue_ads&country=AR&view_all_page_id=${externalId}`;
  }
  return `https://adstransparency.google.com/advertiser/${externalId}?region=AR`;
}

/**
 * Devuelve una URL apta para publicar: sin `access_token` y, para los `render_ad` de Meta
 * (que no abren sin token), el enlace equivalente de la biblioteca pública.
 */
export function sanitizePublicAdUrl(url: string): string {
  const renderAdId = url.match(/facebook\.com\/ads\/archive\/render_ad\/?\?(?:[^#]*&)?id=(\d+)/i)?.[1];
  if (renderAdId) return `https://www.facebook.com/ads/library/?id=${renderAdId}`;
  return url
    .replace(/([?&])access_token=[^&#]*/gi, '$1')
    .replace(/([?&])&+/g, '$1')
    .replace(/[?&]+(?=#|$)/, '');
}

/** Serializa los JSON públicos sanitizando toda URL, sin importar en qué campo esté. */
export function stringifyPublicJson(data: unknown): string {
  return JSON.stringify(
    data,
    (_key, value: unknown) =>
      typeof value === 'string' && /^https?:\/\//i.test(value) ? sanitizePublicAdUrl(value) : value,
    2
  );
}

export function getAdSnapshotUrl(platform: string, platformAdId: string, adUrl?: string | null): string {
  if (adUrl && adUrl.startsWith('http')) return sanitizePublicAdUrl(adUrl);
  if (platform === 'meta') {
    return `https://www.facebook.com/ads/library/?id=${platformAdId}`;
  }
  return `https://adstransparency.google.com/creative/${platformAdId}?region=AR`;
}

export function findSharedPrefix(names: string[]): string | null {
  if (!names || names.length < 2) return null;
  const tokenized = names.map((n) => n.trim().split(/\s+/));
  const firstTokens = tokenized[0];
  if (!firstTokens || firstTokens.length === 0) return null;
  const firstWord = firstTokens[0];
  if (!firstWord || firstWord.length < 4) return null;

  // Verificar coincidencia de la primera palabra en >= 50% de los miembros (mínimo 2)
  const matchFirst = tokenized.filter(
    (t) => t[0]?.toLowerCase() === firstWord.toLowerCase()
  ).length;

  if (matchFirst < Math.max(2, Math.ceil(names.length * 0.5))) {
    return null;
  }

  let prefix = firstWord;
  if (firstTokens.length > 1 && firstTokens[1]) {
    const secondWord = firstTokens[1];
    const matchSecond = tokenized.filter(
      (t) =>
        t.length > 1 &&
        t[0]?.toLowerCase() === firstWord.toLowerCase() &&
        t[1]?.toLowerCase() === secondWord.toLowerCase()
    ).length;
    if (matchSecond >= Math.max(2, Math.ceil(names.length * 0.5))) {
      prefix = `${firstWord} ${secondWord}`;
    }
  }

  // Para 2 miembros, exigir prefijo de al menos 2 palabras para evitar palabras genéricas
  if (names.length === 2 && !prefix.includes(' ')) {
    return null;
  }

  return prefix;
}

export function generateDescriptiveClusterLabel(
  cluster: {
    id?: string;
    label?: string;
    description?: string | null;
    primary_stance?: string | null;
    metrics?: { entity_id?: string | null; entity_name?: string | null } | null;
    members: Array<{
      name: string;
      is_official?: boolean;
      spend_usd_midpoint?: number;
      spendArs?: string;
      spendUsd?: string;
    }>;
  },
  layer: 'a' | 'c'
): string {
  const count = cluster.members.length;
  const sortedMembers = [...cluster.members].sort(
    (a, b) => (b.spend_usd_midpoint || 0) - (a.spend_usd_midpoint || 0)
  );

  // 1. Miembro oficial
  const official = sortedMembers.find((m) => m.is_official);
  if (official) {
    return `Red con cuenta oficial: ${official.name} · ${count} ${count === 1 ? 'cuenta' : 'cuentas'}`;
  }

  // 2. Capa C o entidad objetivo explícita
  const entityName =
    cluster.metrics?.entity_name ||
    cluster.label?.match(/(?:sobre|contra|a favor de|vinculada a)\s+([^·]+)/i)?.[1]?.trim();

  if ((layer === 'c' || cluster.metrics?.entity_name) && entityName) {
    const rawStance = cluster.primary_stance;
    let stance: 'for' | 'against' | 'neutral' = 'neutral';

    if (rawStance === 'for') {
      stance = 'for';
    } else if (rawStance === 'against') {
      stance = 'against';
    } else if (rawStance === 'neutral') {
      stance = 'neutral';
    } else {
      const textToInspect = `${cluster.description || ''} ${cluster.label || ''}`.toLowerCase();
      if (textToInspect.includes('(for)') || textToInspect.includes('a favor')) {
        stance = 'for';
      } else if (
        textToInspect.includes('(against)') ||
        textToInspect.includes('en contra') ||
        textToInspect.includes('contra')
      ) {
        stance = 'against';
      } else {
        stance = 'neutral';
      }
    }

    if (stance === 'for') {
      return `Postura similar a favor de ${entityName} · ${count} cuentas`;
    }
    if (stance === 'against') {
      return `Postura similar contra ${entityName} · ${count} cuentas`;
    }
    return `Pauta sobre ${entityName} · ${count} cuentas`;
  }

  // 3. Prefijo compartido (ej. "Argentina Informa", "Escobar")
  const prefix = findSharedPrefix(cluster.members.map((m) => m.name));
  if (prefix && prefix.length >= 4) {
    return `Red «${prefix}» · ${count} páginas`;
  }

  // 4. Cuentas de mayor inversión
  const top2 = sortedMembers.slice(0, 2).map((m) => m.name.trim());
  if (top2.length === 2) {
    return `Red ${top2[0]} y ${top2[1]} · ${count} cuentas`;
  }
  if (top2.length === 1) {
    return `Red ${top2[0]} · 1 cuenta`;
  }

  return `Red · ${count} cuentas`;
}

export interface CommercialIntermediary {
  advertiser_id: string;
  platform: string;
  platform_id: string;
  name: string;
  total_spend_usd: number;
  spend_min_usd: number;
  spend_max_usd: number;
  total_spend_ars: number;
  spend_min_ars: number;
  spend_max_ars: number;
  ads_count: number;
  avg_ticket_usd: number;
  avg_ticket_ars: number;
  top_regions: string[];
  official_library_url: string;
}

export interface ExtraterritorialOutsideJurisdiction {
  province: string;
  spend_usd: number;
  spend_ars: number;
}

export interface ExtraterritorialSpend {
  entity_id: string;
  entity_name: string;
  home_jurisdiction: string;
  total_targeted_usd: number;
  total_targeted_ars: number;
  local_spend_usd: number;
  local_spend_ars: number;
  outside_spend_usd: number;
  outside_spend_ars: number;
  outside_pct: number;
  top_outside_jurisdictions: ExtraterritorialOutsideJurisdiction[];
}

export interface EmergingUnlistedTarget {
  name: string;
  ads_count: number;
  estimated_spend_usd: number;
  estimated_spend_ars: number;
  dominant_stance: 'for' | 'against' | 'neutral';
  top_advertisers: string[];
}

export interface PaidPollster {
  advertiser_id: string;
  name: string;
  platform: string;
  ads_count: number;
  total_spend_usd: number;
  total_spend_ars: number;
  sample_quote: string;
  official_library_url: string;
}

export const COMMERCIAL_AGENCY_REGEX = /\b(S\.?R\.?L\.?|S\.?A\.?S\.?|S\.?A\.?|Media|Consult|Iprospect|25WATTS|Performance Online)\b/i;
export const COMMERCIAL_EXCLUDE_REGEX = /\b(Fundaci[oó]n|Asociaci[oó]n|Sindicato|Cooperativa)\b/i;

export function isCommercialAgencyName(name: string, byline?: string | null): boolean {
  if (COMMERCIAL_EXCLUDE_REGEX.test(name) || (byline && COMMERCIAL_EXCLUDE_REGEX.test(byline))) {
    return false;
  }
  return COMMERCIAL_AGENCY_REGEX.test(name) || (byline ? COMMERCIAL_AGENCY_REGEX.test(byline) : false);
}

export function normalizeProvinceFromGeo(raw: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'Argentina' || trimmed === 'AR') return null;

  if (PROVINCE_NAMES[trimmed]) {
    const prov = PROVINCE_NAMES[trimmed]!;
    if (prov === 'Ciudad Autónoma de Buenos Aires') return 'CABA';
    if (prov === 'Tierra del Fuego, Antártida e Islas del Atlántico Sur') return 'Tierra del Fuego';
    return prov;
  }

  const cleaned = trimmed.replace(/\s+(Province|Provincia)$/i, '').trim();
  if (!cleaned || cleaned === 'Argentina' || cleaned === 'AR') return null;

  // Normalización estricta a las 24 jurisdicciones provinciales argentinas
  if (/CABA|Ciudad Aut[oó]noma|Capital Federal/i.test(cleaned)) return 'CABA';
  if (
    /Buenos Aires/i.test(cleaned) ||
    /\b(Luj[aá]n|La Plata|Mar del Plata|Bah[ií]a Blanca|Vicente L[oó]pez|Lan[uú]s|Campana|Quilmes|San Isidro|Avellaneda|Mor[oó]n|San Mart[ií]n|Tigre|Pilar|Tandil|Z[aá]rate|Olavarr[ií]a|Pergamino|San Nicol[aá]s|Jun[ií]n|Necochea|Partido)\b/i.test(cleaned)
  ) {
    return 'Buenos Aires';
  }
  if (/C[oó]rdoba|R[ií]o Cuarto|Rio Cuarto|Villa Mar[ií]a|Carlos Paz|San Francisco/i.test(cleaned)) return 'Córdoba';
  if (/Santa Fe|Rosario|Rafaela|Venado Tuerto/i.test(cleaned)) return 'Santa Fe';
  if (/Mendoza|San Rafael|Godoy Cruz|Guaymall[eé]n/i.test(cleaned)) return 'Mendoza';
  if (/Corrientes|Goya|Paso de los Libres/i.test(cleaned)) return 'Corrientes';
  if (/Entre R[ií]os|Paran[aá]|Concordia|Gualeguaych[uú]/i.test(cleaned)) return 'Entre Ríos';
  if (/Chaco|Resistencia|S[aá]enz Pe[nñ]a/i.test(cleaned)) return 'Chaco';
  if (/San Juan|Chimbas/i.test(cleaned)) return 'San Juan';
  if (/Salta|San Ram[oó]n de la Nueva Or[aá]n|Tartagal/i.test(cleaned)) return 'Salta';
  if (/Tucum[aá]n|Yerba Buena|Concepci[oó]n/i.test(cleaned)) return 'Tucumán';
  if (/Neuqu[eé]n|San Mart[ií]n de los Andes/i.test(cleaned)) return 'Neuquén';
  if (/Misiones|Posadas|Ober[aá]|Eldorado|Puerto Iguaz[uú]/i.test(cleaned)) return 'Misiones';
  if (/R[ií]o Negro|Bariloche|San Carlos de Bariloche|General Roca|Viedma|Cipolletti/i.test(cleaned)) return 'Río Negro';
  if (/Jujuy|Palpal[aá]/i.test(cleaned)) return 'Jujuy';
  if (/Chubut|Comodoro Rivadavia|Trelew|Puerto Madryn|Rawson|Esquel/i.test(cleaned)) return 'Chubut';
  if (/San Luis|Villa Mercedes/i.test(cleaned)) return 'San Luis';
  if (/Catamarca/i.test(cleaned)) return 'Catamarca';
  if (/La Rioja|Chilecito/i.test(cleaned)) return 'La Rioja';
  if (/La Pampa|Santa Rosa|General Pico/i.test(cleaned)) return 'La Pampa';
  if (/Santa Cruz|R[ií]o Gallegos|Caleta Olivia/i.test(cleaned)) return 'Santa Cruz';
  if (/Santiago del Estero|La Banda/i.test(cleaned)) return 'Santiago del Estero';
  if (/Formosa|Clorinda/i.test(cleaned)) return 'Formosa';
  if (/Tierra del Fuego|Ushuaia|R[ií]o Grande/i.test(cleaned)) return 'Tierra del Fuego';

  return null;
}

/**
 * Avisos que entran en los cálculos. Quedan afuera los de Meta cobrados en otra moneda que el peso:
 * son de cuentas ajenas a la política argentina que Meta dio de baja o marcó por no declarar financiador,
 * y ni su texto ni su destino se pueden verificar.
 */
const LOCAL_CURRENCY = `(platform <> 'meta' OR coalesce(raw_payload->>'currency', 'ARS') = 'ARS')`;
const LOCAL_ADS = sql.raw(`(SELECT * FROM raw_ads WHERE ${LOCAL_CURRENCY} AND ${publishedAdsSql('raw_ads')})`);
const LOCAL_ADS_ANY_DATE = sql.raw(`(SELECT * FROM raw_ads WHERE ${LOCAL_CURRENCY})`);

export interface FunderRow extends SpendTotals {
  kind: FunderKind;
  window_days: number | null;
  ad_count: number;
  account_count: number;
}

/** Gasto de Meta según quién declara pagarlo. Siempre devuelve los cuatro grupos, en el mismo orden. */
export function computeFunders(rows: FunderRow[], windowDays: number | null): FunderSpend[] {
  return FUNDER_KINDS.map((kind) => {
    const row = rows.find((r) => r.kind === kind && r.window_days === windowDays);
    return {
      kind,
      ...toRangeValues(row ?? NO_SPEND),
      ad_count: row?.ad_count ?? 0,
      account_count: row?.account_count ?? 0,
    };
  });
}

export function computeCommercialIntermediaries(params: {
  advertisers: Array<{
    id: string;
    platform: string;
    platformId: string;
    name: string;
    byline?: string | null;
    isOfficial: boolean;
    totalCreatives: number;
    spendUsd: string | null;
    spendArs: string | null;
    regions?: string[] | null;
  }>;
  advertiserTopRegionsMap?: Map<string, string[]>;
  spendRanges?: Map<string, AdvertiserWindowSpend>;
}): CommercialIntermediary[] {
  const { advertisers, advertiserTopRegionsMap, spendRanges } = params;

  const filtered = advertisers.filter((a) => {
    if (a.isOfficial) return false;
    return isCommercialAgencyName(a.name, a.byline);
  });

  const sorted = [...filtered].sort((a, b) => {
    const usdA = parseFloat(a.spendUsd || '0');
    const usdB = parseFloat(b.spendUsd || '0');
    return usdB - usdA;
  });

  const top15 = sorted.slice(0, 15);

  return top15.map((a) => {
    const totalSpendUsd = parseFloat(a.spendUsd || '0');
    const totalSpendArs = parseFloat(a.spendArs || '0');
    const adsCount = a.totalCreatives || 0;
    const avgTicketUsd = adsCount > 0 ? Math.round(totalSpendUsd / adsCount) : 0;
    const avgTicketArs = adsCount > 0 ? Math.round(totalSpendArs / adsCount) : 0;
    const range = spendRanges?.get(`${a.id}|null`);

    let topRegions: string[] = [];
    if (advertiserTopRegionsMap && advertiserTopRegionsMap.has(a.id)) {
      const rawRegions = advertiserTopRegionsMap.get(a.id)!;
      const normalized = rawRegions
        .map(normalizeProvinceFromGeo)
        .filter((r): r is string => Boolean(r));
      topRegions = Array.from(new Set(normalized)).slice(0, 2);
    } else if (a.regions && Array.isArray(a.regions)) {
      const normalized = a.regions
        .map(normalizeProvinceFromGeo)
        .filter((r): r is string => Boolean(r));
      topRegions = Array.from(new Set(normalized)).slice(0, 2);
    }

    if (topRegions.length === 0) {
      topRegions = ['Nacional'];
    }

    return {
      advertiser_id: a.id,
      platform: a.platform,
      platform_id: a.platformId,
      name: a.name,
      total_spend_usd: Math.round(totalSpendUsd),
      spend_min_usd: Math.round(range?.usd_min ?? totalSpendUsd),
      spend_max_usd: Math.round(range?.usd_max ?? totalSpendUsd),
      total_spend_ars: Math.round(totalSpendArs),
      spend_min_ars: Math.round(range?.ars_min ?? totalSpendArs),
      spend_max_ars: Math.round(range?.ars_max ?? totalSpendArs),
      ads_count: adsCount,
      avg_ticket_usd: avgTicketUsd,
      avg_ticket_ars: avgTicketArs,
      top_regions: topRegions,
      official_library_url: getTransparencyUrl(a.platform, a.platformId),
    };
  });
}

export const PROVINCIAL_ACTORS_MAP: Record<string, { name: string; home_jurisdiction: string }> = {
  'gobierno-cordoba': { name: 'Gobierno de Córdoba', home_jurisdiction: 'Córdoba' },
  'martin-llaryora': { name: 'Martín Llaryora', home_jurisdiction: 'Córdoba' },
  'gobierno-santa-fe': { name: 'Gobierno de Santa Fe', home_jurisdiction: 'Santa Fe' },
  'maximiliano-pullaro': { name: 'Maximiliano Pullaro', home_jurisdiction: 'Santa Fe' },
  'gobierno-caba': { name: 'Gobierno de la Ciudad de Buenos Aires', home_jurisdiction: 'CABA' },
  'gobierno-pba': { name: 'Gobierno de la Provincia de Buenos Aires', home_jurisdiction: 'Buenos Aires' },
  'axel-kicillof': { name: 'Axel Kicillof', home_jurisdiction: 'Buenos Aires' },
  'gobierno-mendoza': { name: 'Gobierno de Mendoza', home_jurisdiction: 'Mendoza' },
  'alfredo-cornejo': { name: 'Alfredo Cornejo', home_jurisdiction: 'Mendoza' },
  'gobierno-neuquen': { name: 'Gobierno del Neuquén', home_jurisdiction: 'Neuquén' },
  'gobierno-chubut': { name: 'Gobierno del Chubut', home_jurisdiction: 'Chubut' },
  'ignacio-torres': { name: 'Ignacio Torres', home_jurisdiction: 'Chubut' },
  'gobierno-tucuman': { name: 'Gobierno de Tucumán', home_jurisdiction: 'Tucumán' },
  'gobierno-jujuy': { name: 'Gobierno de Jujuy', home_jurisdiction: 'Jujuy' },
  'gobierno-san-luis': { name: 'Gobierno de San Luis', home_jurisdiction: 'San Luis' },
  'claudio-poggi': { name: 'Claudio Poggi', home_jurisdiction: 'San Luis' },
  'gobierno-rio-negro': { name: 'Gobierno de Río Negro', home_jurisdiction: 'Río Negro' },
  'alberto-weretilneck': { name: 'Alberto Weretilneck', home_jurisdiction: 'Río Negro' },
  'gobierno-corrientes': { name: 'Gobierno de Corrientes', home_jurisdiction: 'Corrientes' },
  'gobierno-santiago-del-estero': { name: 'Gobierno de Santiago del Estero', home_jurisdiction: 'Santiago del Estero' },
  'gobierno-chaco': { name: 'Gobierno del Chaco', home_jurisdiction: 'Chaco' },
  'gobierno-entre-rios': { name: 'Gobierno de Entre Ríos', home_jurisdiction: 'Entre Ríos' },
  'gobierno-salta': { name: 'Gobierno de Salta', home_jurisdiction: 'Salta' },
  'gustavo-saenz': { name: 'Gustavo Sáenz', home_jurisdiction: 'Salta' },
  'gobierno-la-pampa': { name: 'Gobierno de La Pampa', home_jurisdiction: 'La Pampa' },
  'gobierno-formosa': { name: 'Gobierno de Formosa', home_jurisdiction: 'Formosa' },
};

const PUBLISH_EXTRATERRITORIAL: boolean = false;

export function computeExtraterritorialSpend(params: {
  entities?: Array<{ id: string; name: string }>;
  advertisers?: Array<{ id: string; entityId: string | null }>;
  rawAds?: Array<{
    id: string;
    advertiserId: string;
    geoTargetingIncluded: string[] | null;
    spendRangeMinUsdHistorical: string | null;
    spendRangeMaxUsdHistorical: string | null;
    spendRangeMinArs: string | null;
    spendRangeMaxArs: string | null;
  }>;
  targetSpendRows?: Array<{
    entity_id: string;
    raw_region: string;
    spend_usd: number | string;
    spend_ars: number | string;
  }>;
}): ExtraterritorialSpend[] {
  const entityNameMap = new Map<string, string>();
  if (params.entities) {
    for (const e of params.entities) {
      entityNameMap.set(e.id, e.name);
    }
  }

  const actorStats = new Map<
    string,
    {
      local_usd: number;
      local_ars: number;
      outside_usd: number;
      outside_ars: number;
      outside_by_prov: Map<string, { usd: number; ars: number }>;
    }
  >();

  for (const entityId of Object.keys(PROVINCIAL_ACTORS_MAP)) {
    actorStats.set(entityId, {
      local_usd: 0,
      local_ars: 0,
      outside_usd: 0,
      outside_ars: 0,
      outside_by_prov: new Map(),
    });
  }

  // 1. Agregación desde filas SQL ya calculadas
  if (params.targetSpendRows && params.targetSpendRows.length > 0) {
    for (const row of params.targetSpendRows) {
      const actorMeta = PROVINCIAL_ACTORS_MAP[row.entity_id];
      if (!actorMeta) continue;

      const normProv = normalizeProvinceFromGeo(row.raw_region);
      if (!normProv) continue;

      const stats = actorStats.get(row.entity_id)!;
      const usd = typeof row.spend_usd === 'number' ? row.spend_usd : parseFloat(row.spend_usd || '0');
      const ars = typeof row.spend_ars === 'number' ? row.spend_ars : parseFloat(row.spend_ars || '0');

      if (normProv === actorMeta.home_jurisdiction) {
        stats.local_usd += usd;
        stats.local_ars += ars;
      } else {
        stats.outside_usd += usd;
        stats.outside_ars += ars;
        const current = stats.outside_by_prov.get(normProv) ?? { usd: 0, ars: 0 };
        current.usd += usd;
        current.ars += ars;
        stats.outside_by_prov.set(normProv, current);
      }
    }
  } else if (params.rawAds && params.advertisers) {
    // 2. Agregación en memoria (tests unitarios / fallback)
    const advToEntity = new Map<string, string>();
    for (const a of params.advertisers) {
      if (a.entityId && PROVINCIAL_ACTORS_MAP[a.entityId]) {
        advToEntity.set(a.id, a.entityId);
      }
    }

    for (const ad of params.rawAds) {
      const entityId = advToEntity.get(ad.advertiserId);
      if (!entityId) continue;
      const actorMeta = PROVINCIAL_ACTORS_MAP[entityId]!;

      const rawGeo = ad.geoTargetingIncluded || [];
      const normalizedProvinces = Array.from(
        new Set(rawGeo.map(normalizeProvinceFromGeo).filter((p): p is string => Boolean(p)))
      );
      if (normalizedProvinces.length === 0) continue;

      const minUsd = parseFloat(ad.spendRangeMinUsdHistorical || '0');
      const maxUsd = parseFloat(ad.spendRangeMaxUsdHistorical || String(minUsd));
      const midUsd = (minUsd + maxUsd) / 2 || minUsd;

      const minArs = parseFloat(ad.spendRangeMinArs || '0');
      const maxArs = parseFloat(ad.spendRangeMaxArs || String(minArs));
      const midArs = (minArs + maxArs) / 2 || minArs;

      const usdPerProv = midUsd / normalizedProvinces.length;
      const arsPerProv = midArs / normalizedProvinces.length;

      const stats = actorStats.get(entityId)!;
      for (const prov of normalizedProvinces) {
        if (prov === actorMeta.home_jurisdiction) {
          stats.local_usd += usdPerProv;
          stats.local_ars += arsPerProv;
        } else {
          stats.outside_usd += usdPerProv;
          stats.outside_ars += arsPerProv;
          const current = stats.outside_by_prov.get(prov) ?? { usd: 0, ars: 0 };
          current.usd += usdPerProv;
          current.ars += arsPerProv;
          stats.outside_by_prov.set(prov, current);
        }
      }
    }
  }

  const results: ExtraterritorialSpend[] = [];

  for (const [entityId, stats] of actorStats.entries()) {
    const actorMeta = PROVINCIAL_ACTORS_MAP[entityId]!;
    const totalTargetedUsd = Math.round(stats.local_usd + stats.outside_usd);
    const totalTargetedArs = Math.round(stats.local_ars + stats.outside_ars);

    // Requisito: para cada actor provincial con gasto segmentado > USD 1.000
    if (totalTargetedUsd <= 1000) continue;

    const outsideUsd = Math.round(stats.outside_usd);
    const outsideArs = Math.round(stats.outside_ars);
    const localUsd = Math.round(stats.local_usd);
    const localArs = Math.round(stats.local_ars);

    const outsidePct =
      totalTargetedUsd > 0
        ? Math.round((stats.outside_usd / (stats.local_usd + stats.outside_usd)) * 1000) / 10
        : 0;

    const topOutside = Array.from(stats.outside_by_prov.entries())
      .sort((a, b) => b[1].usd - a[1].usd)
      .slice(0, 3)
      .map(([province, sp]) => ({
        province,
        spend_usd: Math.round(sp.usd),
        spend_ars: Math.round(sp.ars),
      }));

    results.push({
      entity_id: entityId,
      entity_name: entityNameMap.get(entityId) ?? actorMeta.name,
      home_jurisdiction: actorMeta.home_jurisdiction,
      total_targeted_usd: totalTargetedUsd,
      total_targeted_ars: totalTargetedArs,
      local_spend_usd: localUsd,
      local_spend_ars: localArs,
      outside_spend_usd: outsideUsd,
      outside_spend_ars: outsideArs,
      outside_pct: outsidePct,
      top_outside_jurisdictions: topOutside,
    });
  }

  return results.sort((a, b) => b.outside_spend_usd - a.outside_spend_usd);
}

export const GENERIC_UNLISTED_TARGETS_REGEX =
  /^(gobierno|argentina|estado|naci[oó]n|provincia|municipio|municipalidad|unlisted_target|ministerio|secretar[ií]a|presidencia|partido|frente|alianza|sociedad|pueblo|gente)$/i;

export function normalizeUnlistedTargetName(raw: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 3) return null;

  if (GENERIC_UNLISTED_TARGETS_REGEX.test(trimmed)) return null;

  if (/^(gobierno|estado|provincia|municipio)\s+(de\s+)?(la\s+)?(argentina|naci[oó]n|nacional|estado)$/i.test(trimmed)) {
    return null;
  }

  return trimmed;
}

export function computeEmergingUnlistedTargets(params: {
  classifications: Array<{
    rawAdId: string;
    unlistedTargetsJson: Array<{ name: string; stance: 'for' | 'against' | 'neutral' }> | null;
  }>;
  rawAdMap: Map<
    string,
    {
      advertiserId: string;
      spendRangeMinUsdHistorical: string | null;
      spendRangeMaxUsdHistorical: string | null;
      spendRangeMinArs: string | null;
      spendRangeMaxArs: string | null;
    }
  >;
  advMap: Map<string, { name: string }>;
}): EmergingUnlistedTarget[] {
  const { classifications, rawAdMap, advMap } = params;

  const targetMap = new Map<
    string,
    {
      displayName: string;
      adIds: Set<string>;
      spendUsd: number;
      spendArs: number;
      stances: { for: number; against: number; neutral: number };
      advertisers: Map<string, number>;
    }
  >();

  for (const c of classifications) {
    if (!c.unlistedTargetsJson || !Array.isArray(c.unlistedTargetsJson) || c.unlistedTargetsJson.length === 0) {
      continue;
    }

    const ad = rawAdMap.get(c.rawAdId);
    if (!ad) continue;

    const minUsd = parseFloat(ad.spendRangeMinUsdHistorical || '0');
    const maxUsd = parseFloat(ad.spendRangeMaxUsdHistorical || String(minUsd));
    const midUsd = (minUsd + maxUsd) / 2 || minUsd;

    const minArs = parseFloat(ad.spendRangeMinArs || '0');
    const maxArs = parseFloat(ad.spendRangeMaxArs || String(minArs));
    const midArs = (minArs + maxArs) / 2 || minArs;

    const adv = advMap.get(ad.advertiserId);
    const advName = adv?.name || 'Anunciante sin identificar';

    const validTargets = c.unlistedTargetsJson
      .map((t) => ({ ...t, cleanName: normalizeUnlistedTargetName(t.name) }))
      .filter((t): t is typeof t & { cleanName: string } => Boolean(t.cleanName));

    if (validTargets.length === 0) continue;

    const shareUsd = midUsd / validTargets.length;
    const shareArs = midArs / validTargets.length;

    for (const t of validTargets) {
      const canonKey = t.cleanName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .trim();

      let existing = targetMap.get(canonKey);
      if (!existing) {
        existing = {
          displayName: t.cleanName,
          adIds: new Set(),
          spendUsd: 0,
          spendArs: 0,
          stances: { for: 0, against: 0, neutral: 0 },
          advertisers: new Map(),
        };
        targetMap.set(canonKey, existing);
      }

      existing.adIds.add(c.rawAdId);
      existing.spendUsd += shareUsd;
      existing.spendArs += shareArs;

      const stanceKey = t.stance === 'for' ? 'for' : t.stance === 'against' ? 'against' : 'neutral';
      existing.stances[stanceKey] += shareUsd;

      existing.advertisers.set(advName, (existing.advertisers.get(advName) || 0) + shareUsd);
    }
  }

  const results: EmergingUnlistedTarget[] = [];

  for (const data of targetMap.values()) {
    let dominant_stance: 'for' | 'against' | 'neutral' = 'neutral';
    if (data.stances.for >= data.stances.against && data.stances.for > data.stances.neutral) {
      dominant_stance = 'for';
    } else if (data.stances.against > data.stances.for && data.stances.against > data.stances.neutral) {
      dominant_stance = 'against';
    } else {
      dominant_stance = 'neutral';
    }

    const topAdvertisers = Array.from(data.advertisers.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([name]) => name);

    results.push({
      name: data.displayName,
      ads_count: data.adIds.size,
      estimated_spend_usd: Math.round(data.spendUsd),
      estimated_spend_ars: Math.round(data.spendArs),
      dominant_stance,
      top_advertisers: topAdvertisers,
    });
  }

  return results
    .sort((a, b) => b.estimated_spend_usd - a.estimated_spend_usd)
    .slice(0, 15);
}

export const POLLSTER_NAME_REGEX = /encuest|opini[oó]n|survea|consultora|sondeo/i;
export const POLLSTER_TOPICS = new Set(['polling', 'encuestas', 'sondeo', 'opinion_publica']);

export function cleanSampleQuote(raw: string | null | undefined): string {
  if (!raw) return 'Estudio de opinión pública y sondeos digitales';
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Estudio de opinión pública y sondeos digitales';
  if (cleaned.length <= 140) return cleaned;
  return cleaned.slice(0, 137).trim() + '...';
}

export function computePaidPollsters(params: {
  advertisers: Array<{
    id: string;
    platform: string;
    platformId: string;
    name: string;
    byline?: string | null;
    isOfficial: boolean;
    matchSource?: string | null;
    totalCreatives: number;
    spendUsd: string | null;
    spendArs: string | null;
  }>;
  classifications?: Array<{
    rawAdId: string;
    topic: string | null;
  }>;
  rawAdMap?: Map<
    string,
    {
      advertiserId: string;
      bodyText?: string | null;
      titleText?: string | null;
    }
  >;
  pollsterQuotesMap?: Map<string, string>;
}): PaidPollster[] {
  const { advertisers, classifications, rawAdMap, pollsterQuotesMap } = params;

  const pollsterAdvIdsFromTopic = new Set<string>();
  if (classifications && rawAdMap) {
    for (const c of classifications) {
      if (c.topic && POLLSTER_TOPICS.has(c.topic.toLowerCase())) {
        const ad = rawAdMap.get(c.rawAdId);
        if (ad?.advertiserId) {
          pollsterAdvIdsFromTopic.add(ad.advertiserId);
        }
      }
    }
  }

  const matchingAdvs = advertisers.filter((a) => {
    if (a.isOfficial || a.matchSource === 'verified') return false;

    const matchesNameOrByline =
      POLLSTER_NAME_REGEX.test(a.name) || (a.byline ? POLLSTER_NAME_REGEX.test(a.byline) : false);
    const matchesTopic = pollsterAdvIdsFromTopic.has(a.id);

    return matchesNameOrByline || matchesTopic;
  });

  const sorted = [...matchingAdvs].sort((a, b) => {
    const usdA = parseFloat(a.spendUsd || '0');
    const usdB = parseFloat(b.spendUsd || '0');
    return usdB - usdA;
  });

  const top10 = sorted.slice(0, 10);

  return top10.map((a) => {
    const totalUsd = Math.round(parseFloat(a.spendUsd || '0'));
    const totalArs = Math.round(parseFloat(a.spendArs || '0'));
    const adsCount = a.totalCreatives || 0;

    let quote = pollsterQuotesMap?.get(a.id) || null;
    if (!quote && rawAdMap) {
      for (const ad of rawAdMap.values()) {
        if (ad.advertiserId === a.id && (ad.bodyText || ad.titleText)) {
          quote = ad.bodyText || ad.titleText || null;
          break;
        }
      }
    }

    return {
      advertiser_id: a.id,
      name: a.name,
      platform: a.platform,
      ads_count: adsCount,
      total_spend_usd: totalUsd,
      total_spend_ars: totalArs,
      sample_quote: cleanSampleQuote(quote),
      official_library_url: getTransparencyUrl(a.platform, a.platformId),
    };
  });
}

export async function updateExistingClustersData(): Promise<void> {
  const clustersFilePath = path.join(GENERATED_DIR, 'clusters.json');
  try {
    const rawContent = await fs.readFile(clustersFilePath, 'utf-8');
    const existing = JSON.parse(rawContent);

    const entities = loadEntitiesJson();
    const officialAccountIds = new Set<string>();
    for (const ent of entities) {
      if (Array.isArray(ent.official_accounts)) {
        for (const acc of ent.official_accounts) {
          officialAccountIds.add(acc);
          officialAccountIds.add(`meta:${acc}`);
          officialAccountIds.add(`google:${acc}`);
        }
      } else if (ent.official_accounts && typeof ent.official_accounts === 'object') {
        const metaAccs = (ent.official_accounts as { meta?: string[]; google?: string[] }).meta ?? [];
        const googleAccs = (ent.official_accounts as { meta?: string[]; google?: string[] }).google ?? [];
        for (const m of metaAccs) {
          officialAccountIds.add(m);
          officialAccountIds.add(`meta:${m}`);
        }
        for (const g of googleAccs) {
          officialAccountIds.add(g);
          officialAccountIds.add(`google:${g}`);
        }
      }
    }

    const db = getDb();
    const dbClusters = await db.select().from(schema.clusters).catch(() => []);
    const dbClusterMap = new Map(dbClusters.map((cl) => [cl.id, cl]));

    const transformCluster = (c: any, layer: 'a' | 'c') => {
      const members = (c.members || [])
        .map((m: any) => ({
          ...m,
          is_official: m.is_official ?? officialAccountIds.has(m.advertiser_id),
        }))
        .sort((a: any, b: any) => (b.spend_usd_midpoint || 0) - (a.spend_usd_midpoint || 0));

      let stance = c.primary_stance;
      if (layer === 'c') {
        const dbCl = dbClusterMap.get(c.id);
        const desc = dbCl?.description || c.description || '';
        const name = dbCl?.name || '';
        if (desc.includes('(for)') || name.includes('a favor')) {
          stance = 'for';
        } else if (desc.includes('(against)') || name.includes('en contra')) {
          stance = 'against';
        } else if (desc.includes('(mixed)') || name.includes('sobre')) {
          stance = 'neutral';
        } else if (c.primary_stance === 'for') {
          stance = 'for';
        } else if (c.primary_stance === 'against') {
          stance = 'against';
        } else {
          stance = 'neutral';
        }
      }

      const label = generateDescriptiveClusterLabel({ ...c, primary_stance: stance, members }, layer);

      return {
        ...c,
        label,
        primary_stance: stance,
        members,
      };
    };

    const layerA = (existing.layer_a || [])
      .map((c: any) => transformCluster(c, 'a'))
      .sort((a: any, b: any) => {
        const sumA = a.members.reduce((acc: number, m: any) => acc + (m.spend_usd_midpoint || 0), 0);
        const sumB = b.members.reduce((acc: number, m: any) => acc + (m.spend_usd_midpoint || 0), 0);
        return sumB - sumA;
      });

    const layerC = (existing.layer_c || []).map((c: any) => transformCluster(c, 'c'));

    const updatedData: ClustersData = {
      ...existing,
      layer_a: layerA,
      layer_c: layerC,
    };

    const updatedIntermediaries = (existing.commercial_intermediaries || []).map((item: any) => {
      const normRegions = (item.top_regions || [])
        .map(normalizeProvinceFromGeo)
        .filter((r: any): r is string => Boolean(r));
      const deduped = Array.from(new Set(normRegions)).slice(0, 2);
      return {
        ...item,
        top_regions: deduped.length > 0 ? deduped : ['Nacional'],
      };
    });

    const finalUpdated = {
      ...ClustersSchema.parse(updatedData),
      commercial_intermediaries: updatedIntermediaries,
    };

    await fs.writeFile(
      clustersFilePath,
      stringifyPublicJson(finalUpdated)
    );
    console.log('✅ clusters.json actualizado con ordenamiento por gasto, is_official y nueva terminología.');
  } catch (err) {
    console.warn('No se pudo actualizar clusters.json existente:', err);
  }
}

/** Último día en que se vio activo un aviso. Los que siguen en curso no tienen fin: vale la última actualización. */
const LAST_ACTIVE_DAY = sql.raw(
  `greatest(r.first_served, least(coalesce(r.last_served, r.updated_at), now()))::date`
);

const WEEKLY_GROUP_BY_TYPE: Record<string, WeeklyGroup> = {
  state_org: 'state',
  media: 'media_and_foundations',
  agency: 'media_and_foundations',
  organization: 'media_and_foundations',
};

/** Momento de campaña con fechas fijas, en data/periodos.json. */
interface Period {
  id: string;
  name: string;
  start: string;
  end: string;
  /** Sin publicar solo se genera con PREVIEW_PERIODS=1. */
  published: boolean;
  readings: string;
  milestones: Array<{ date: string; label: string }>;
}

/** Semana a semana: gasto total por tipo de cuenta y asuntos leídos en los avisos (data/asuntos.json). */
async function buildWeeklyData(
  db: ReturnType<typeof getDb>,
  entities: Map<string, RawEntity>,
  reviewed: AccountKindsFile['accounts'],
  updatedAt: string,
  weeks: string[],
  period?: Period
) {
  // Un período con fechas propias se publica completo aunque sea anterior al inicio general de Meta.
  const source = period ? LOCAL_ADS_ANY_DATE : LOCAL_ADS;
  const readingsPath = period ? path.resolve(REPO_ROOT, period.readings) : ISSUES_JSON_PATH;
  const { models, readings } = JSON.parse(await fs.readFile(readingsPath, 'utf-8')) as {
    models: string[];
    readings: Record<string, IssueReading>;
  };
  const spendSums = sql.raw(
    ['min_ars', 'max_ars', 'min_usd', 'max_usd']
      .map((key) => {
        const [bound, currency] = key.split('_') as ['min' | 'max', 'ars' | 'usd'];
        const column = (b: string) => `r.spend_range_${b}_${currency === 'usd' ? 'usd_historical' : 'ars'}`;
        const value = bound === 'min' ? `coalesce(${column('min')}, 0)` : `coalesce(${column('max')}, ${column('min')}, 0)`;
        return `sum(${value} * share)::float8 AS ${currency}_${bound}`;
      })
      .join(', ')
  );

  const groupRows = (await db.execute(sql`
    SELECT to_char(w.week, 'YYYY-MM-DD') AS week, r.entity_id, r.reviewed_id, count(*)::int AS ad_count, ${spendSums}
    FROM (
      SELECT r.*, a.entity_id,
        CASE WHEN a.entity_id IS NULL AND a.id IN (SELECT json_array_elements_text(${JSON.stringify(Object.keys(reviewed))}::json)) THEN a.id END AS reviewed_id,
        r.first_served::date AS first_day, ${LAST_ACTIVE_DAY} AS last_day
      FROM ${source} r JOIN advertisers a ON a.id = r.advertiser_id
      WHERE r.first_served IS NOT NULL
    ) r
    JOIN (SELECT value::date AS week FROM json_array_elements_text(${JSON.stringify(weeks)}::json)) w
      ON r.first_day <= w.week + 6 AND r.last_day >= w.week
    CROSS JOIN LATERAL (
      SELECT (least(r.last_day, w.week + 6) - greatest(r.first_day, w.week) + 1)::numeric / (r.last_day - r.first_day + 1) AS share
    ) f
    GROUP BY 1, 2, 3
  `)) as unknown as Array<Omit<WeeklyGroupRow, 'group'> & { entity_id: string | null; reviewed_id: string | null }>;

  const groups = new Map<string, WeeklyGroupRow>();
  const kinds = new Map<string, WeeklyKindRow>();
  for (const { entity_id, reviewed_id, ...row } of groupRows) {
    const type = entity_id ? entities.get(entity_id)?.type : undefined;
    const group: WeeklyGroup = type ? (WEEKLY_GROUP_BY_TYPE[type] ?? 'politics') : 'unlinked';
    if (group === 'unlinked') {
      const { week, ars_min, ars_max, usd_min, usd_max } = row;
      const kind: OutsideKind = (reviewed_id && reviewed[reviewed_id]?.kind) || 'unreviewed';
      const sum = kinds.get(`${week}|${kind}`);
      if (!sum) kinds.set(`${week}|${kind}`, { week, kind, ars_min, ars_max, usd_min, usd_max });
      else for (const key of ['ars_min', 'ars_max', 'usd_min', 'usd_max'] as const) sum[key] += row[key];
    }
    const current = groups.get(`${row.week}|${group}`);
    if (!current) {
      groups.set(`${row.week}|${group}`, { ...row, group });
      continue;
    }
    for (const key of ['ad_count', 'ars_min', 'ars_max', 'usd_min', 'usd_max'] as const) current[key] += row[key];
  }

  const adRows = (await db.execute(sql`
    SELECT read.id AS reading_id, read.advertiser_id, a.name AS advertiser_name, a.entity_id, read.platform, read.platform_ad_id, read.ad_url,
      r.first_served::date::text AS first_day, ${LAST_ACTIVE_DAY}::text AS last_day, ${spendSums}
    FROM json_array_elements_text(${JSON.stringify(Object.keys(readings))}::json) k
    JOIN raw_ads read ON read.id = k.value
    JOIN advertisers a ON a.id = read.advertiser_id
    JOIN ${source} r ON r.advertiser_id = read.advertiser_id AND r.creative_hash = read.creative_hash
    CROSS JOIN (SELECT 1 AS share) f
    WHERE r.first_served IS NOT NULL AND ${LAST_ACTIVE_DAY} >= ${weeks[0]!}::date
    GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9
  `)) as unknown as Array<Omit<WeeklyAdRow, 'ad_url' | 'public_body'> & { entity_id: string | null; platform: string; platform_ad_id: string; ad_url: string | null }>;

  return WeeklySchema.parse(
    buildWeekly({
      updatedAt,
      weeks,
      groups: [...groups.values()],
      kinds: [...kinds.values()],
      ads: adRows.map(({ platform, platform_ad_id, ad_url, entity_id, ...row }) => ({
        ...row,
        public_body: (!entity_id && reviewed[row.advertiser_id]?.kind === 'public_body') || isPublicBody(row.advertiser_name, entity_id ? entities.get(entity_id)?.type : null),
        ad_url: getAdSnapshotUrl(platform, platform_ad_id, ad_url),
      })),
      readings,
      models,
      milestones: period?.milestones ?? [],
    })
  );
}

export async function buildData() {
  const db = getDb();
  await ensureDir(GENERATED_DIR);
  await ensureDir(path.join(GENERATED_DIR, 'entities'));
  const now = new Date();
  const nowIso = now.toISOString();

  // 1. Load entities from data/entities.json
  const rawEntities = loadEntitiesJson(ENTITIES_JSON_PATH);

  const googleShown = GoogleShownFileSchema.parse(JSON.parse(await fs.readFile(GOOGLE_SHOWN_JSON_PATH, 'utf-8')));
  const reviewedAccounts: AccountKindsFile['accounts'] = {
    ...AccountKindsFileSchema.parse(JSON.parse(await fs.readFile(ACCOUNT_KINDS_JSON_PATH, 'utf-8'))).accounts,
    ...Object.fromEntries(
      Object.entries(googleShown.accounts).map(([id, a]) => [
        id,
        { name: a.name, kind: a.kind, quote: a.ads.find((ad) => ad.text)?.text ?? null },
      ])
    ),
  };
  const shownAds = (id: string) => {
    const account = googleShown.accounts[id];
    if (!account) return undefined;
    const { reviewed_at, model_version } = googleShown;
    return { summary: account.summary, ads: account.ads, reviewed_at, model_version };
  };
  /** Cómo se presenta una cuenta que no está en el catálogo. */
  const outsideKind = (adv: { id: string; entityId: string | null }): OutsideKind | undefined =>
    adv.entityId ? undefined : (reviewedAccounts[adv.id]?.kind ?? 'unreviewed');

  const entityMap = new Map<string, RawEntity>();
  for (const ent of rawEntities) {
    entityMap.set(ent.id, ent);
  }

  // 2. Query Neon data
  console.log('Consultando Neon PostgreSQL para anunciantes, anuncios y clasificaciones...');
  let advertisers: (typeof schema.advertisers.$inferSelect)[];
  let classifications: (typeof schema.creativeClassifications.$inferSelect)[];
  let clusters: (typeof schema.clusters.$inferSelect)[];
  let clusterMembers: (typeof schema.clusterMembers.$inferSelect)[];

  let creativeCounts = {
    total_creatives: 0,
    creatives_7d: 0,
    creatives_30d: 0,
    creatives_90d: 0,
  };

  const entityWeeklyOwnSpendMap = new Map<
    string,
    Array<{ week_start: string; own_ars: number; own_usd: number }>
  >();

  const entityPlatformMap = new Map<
    string,
    { metaArs: number; metaUsd: number; googleArs: number; googleUsd: number }
  >();

  const monthlySeries: Array<{
    month: string;
    official_ars: number;
    official_usd: number;
    unverified_ars: number;
    unverified_usd: number;
  }> = [];

  /** Primer mes con cobertura regular (al menos 100 avisos) por plataforma. */
  const platformStart: Record<string, string> = {};

  const rawAdMap = new Map<
    string,
    {
      id: string;
      platform: 'google' | 'meta';
      platformAdId: string;
      advertiserId: string;
      firstServed: Date | null;
      createdAt: Date;
      spendRangeMinArs: string | null;
      spendRangeMaxArs: string | null;
      spendRangeMinUsdHistorical: string | null;
      spendRangeMaxUsdHistorical: string | null;
      adUrl: string | null;
      bodyText: string | null;
      titleText: string | null;
      adType: string | null;
    }
  >();

  const advertiserTopRegionsMap = new Map<string, string[]>();
  const extraterritorialSpendRows: Array<{
    entity_id: string;
    raw_region: string;
    spend_usd: number;
    spend_ars: number;
  }> = [];
  const pollsterSampleQuotesMap = new Map<string, string>();
  const provinceSpendRows: ProvinceSpendRow[] = [];
  const funderRows: FunderRow[] = [];
  const advertiserWindowSpend = new Map<string, AdvertiserWindowSpend>();
  const accountMonthRows: AccountMonthRow[] = [];
  const accountFunderRows: AccountFunderRow[] = [];
  const accountAdRows: AccountAdRow[] = [];

  try {
    advertisers = await db.select().from(schema.advertisers);
    classifications = await db.select().from(schema.creativeClassifications);
    clusters = await db.select().from(schema.clusters);
    clusterMembers = await db.select().from(schema.clusterMembers);

    // Agregación en PostgreSQL para total y ventanas de creatividades sin descargar raw_ads
    const countsRes = await db.execute(sql`
      SELECT
        count(*)::int AS total_creatives,
        count(*) FILTER (WHERE coalesce(first_served, created_at) >= NOW() - INTERVAL '7 days')::int AS creatives_7d,
        count(*) FILTER (WHERE coalesce(first_served, created_at) >= NOW() - INTERVAL '30 days')::int AS creatives_30d,
        count(*) FILTER (WHERE coalesce(first_served, created_at) >= NOW() - INTERVAL '90 days')::int AS creatives_90d
      FROM ${LOCAL_ADS} r
    `);
    const countsRow = (countsRes as unknown as Array<{
      total_creatives: number;
      creatives_7d: number;
      creatives_30d: number;
      creatives_90d: number;
    }>)[0];
    if (countsRow) {
      creativeCounts = {
        total_creatives: Number(countsRow.total_creatives || 0),
        creatives_7d: Number(countsRow.creatives_7d || 0),
        creatives_30d: Number(countsRow.creatives_30d || 0),
        creatives_90d: Number(countsRow.creatives_90d || 0),
      };
    }

    // Agrupación semanal (weeklyMap) resuelta en SQL para el gasto propio por entidad
    const weeklyOwnRes = await db.execute(sql`
      SELECT
        a.entity_id,
        date_trunc('week', coalesce(r.first_served, r.created_at))::date::text as week_start,
        coalesce(sum((coalesce(r.spend_range_min_ars, 0) + coalesce(r.spend_range_max_ars, r.spend_range_min_ars, 0)) / 2), 0)::numeric as own_ars,
        coalesce(sum((coalesce(r.spend_range_min_usd_historical, 0) + coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0)) / 2), 0)::numeric as own_usd
      FROM ${LOCAL_ADS} r
      JOIN advertisers a ON r.advertiser_id = a.id
      WHERE a.entity_id IS NOT NULL AND (a.is_official = true OR a.match_source = 'verified')
      GROUP BY a.entity_id, 2
      ORDER BY 2 ASC
    `);

    for (const row of weeklyOwnRes as unknown as Array<{
      entity_id: string;
      week_start: string;
      own_ars: string | number;
      own_usd: string | number;
    }>) {
      const list = entityWeeklyOwnSpendMap.get(row.entity_id) ?? [];
      list.push({
        week_start: row.week_start,
        own_ars: parseFloat(String(row.own_ars || '0')),
        own_usd: parseFloat(String(row.own_usd || '0')),
      });
      entityWeeklyOwnSpendMap.set(row.entity_id, list);
    }

    // Desglose de plataformas por entidad en SQL
    const platformSpendRes = await db.execute(sql`
      SELECT
        a.entity_id,
        r.platform,
        coalesce(sum((coalesce(r.spend_range_min_ars, 0) + coalesce(r.spend_range_max_ars, r.spend_range_min_ars, 0)) / 2), 0)::numeric as spend_ars,
        coalesce(sum((coalesce(r.spend_range_min_usd_historical, 0) + coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0)) / 2), 0)::numeric as spend_usd
      FROM ${LOCAL_ADS} r
      JOIN advertisers a ON r.advertiser_id = a.id
      WHERE a.entity_id IS NOT NULL AND (a.is_official = true OR a.match_source = 'verified')
      GROUP BY a.entity_id, r.platform
    `);

    for (const row of platformSpendRes as unknown as Array<{
      entity_id: string;
      platform: string;
      spend_ars: string | number;
      spend_usd: string | number;
    }>) {
      const entry = entityPlatformMap.get(row.entity_id) ?? {
        metaArs: 0,
        metaUsd: 0,
        googleArs: 0,
        googleUsd: 0,
      };
      const ars = parseFloat(String(row.spend_ars || '0'));
      const usd = parseFloat(String(row.spend_usd || '0'));
      if (row.platform === 'meta') {
        entry.metaArs += ars;
        entry.metaUsd += usd;
      } else {
        entry.googleArs += ars;
        entry.googleUsd += usd;
      }
      entityPlatformMap.set(row.entity_id, entry);
    }

    // Serie temporal agregada mensual (Oficial vs. Sin verificar) en SQL sin leer raw_payload
    const monthlySeriesRes = await db.execute(sql`
      SELECT
        to_char(date_trunc('month', coalesce(r.first_served, r.created_at)), 'YYYY-MM') as month,
        coalesce(sum(CASE WHEN (a.is_official = true OR a.match_source = 'verified') THEN (coalesce(r.spend_range_min_ars, 0) + coalesce(r.spend_range_max_ars, r.spend_range_min_ars, 0)) / 2 ELSE 0 END), 0)::numeric as official_ars,
        coalesce(sum(CASE WHEN (a.is_official = true OR a.match_source = 'verified') THEN (coalesce(r.spend_range_min_usd_historical, 0) + coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0)) / 2 ELSE 0 END), 0)::numeric as official_usd,
        coalesce(sum(CASE WHEN (a.is_official = false AND (a.match_source IS NULL OR a.match_source != 'verified')) THEN (coalesce(r.spend_range_min_ars, 0) + coalesce(r.spend_range_max_ars, r.spend_range_min_ars, 0)) / 2 ELSE 0 END), 0)::numeric as unverified_ars,
        coalesce(sum(CASE WHEN (a.is_official = false AND (a.match_source IS NULL OR a.match_source != 'verified')) THEN (coalesce(r.spend_range_min_usd_historical, 0) + coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0)) / 2 ELSE 0 END), 0)::numeric as unverified_usd
      FROM ${LOCAL_ADS} r
      JOIN advertisers a ON r.advertiser_id = a.id
      WHERE r.first_served IS NOT NULL OR r.created_at IS NOT NULL
      GROUP BY 1
      ORDER BY 1 ASC
    `);

    for (const row of monthlySeriesRes as unknown as Array<{
      month: string;
      official_ars: string | number;
      official_usd: string | number;
      unverified_ars: string | number;
      unverified_usd: string | number;
    }>) {
      if (!row.month) continue;
      monthlySeries.push({
        month: row.month,
        official_ars: Math.round(parseFloat(String(row.official_ars || '0'))),
        official_usd: Math.round(parseFloat(String(row.official_usd || '0'))),
        unverified_ars: Math.round(parseFloat(String(row.unverified_ars || '0'))),
        unverified_usd: Math.round(parseFloat(String(row.unverified_usd || '0'))),
      });
    }

    const platformStartRes = await db.execute(sql`
      SELECT platform, min(month) AS month
      FROM (
        SELECT platform, to_char(first_served, 'YYYY-MM') AS month
        FROM ${LOCAL_ADS} r
        WHERE first_served IS NOT NULL
        GROUP BY 1, 2
        HAVING count(*) >= 100
      ) m
      GROUP BY platform
    `);
    for (const row of platformStartRes as unknown as Array<{ platform: string; month: string }>) {
      platformStart[row.platform] = row.month;
    }

    // Descarga de anuncios individuales: ÚNICAMENTE para los que tienen match en creative_classifications
    if (classifications.length > 0) {
      const classifiedAdsRes = await db.execute(sql`
        SELECT
          r.id,
          r.platform,
          r.platform_ad_id,
          r.advertiser_id,
          r.first_served,
          r.created_at,
          r.spend_range_min_ars,
          r.spend_range_max_ars,
          r.spend_range_min_usd_historical,
          r.spend_range_max_usd_historical,
          r.ad_url,
          r.body_text,
          r.title_text,
          r.ad_type
        FROM ${LOCAL_ADS} r
        WHERE r.id IN (SELECT raw_ad_id FROM creative_classifications)
      `);

      for (const r of classifiedAdsRes as unknown as Array<{
        id: string;
        platform: 'google' | 'meta';
        platform_ad_id: string;
        advertiser_id: string;
        first_served: Date | string | null;
        created_at: Date | string;
        spend_range_min_ars: string | null;
        spend_range_max_ars: string | null;
        spend_range_min_usd_historical: string | null;
        spend_range_max_usd_historical: string | null;
        ad_url: string | null;
        body_text: string | null;
        title_text: string | null;
        ad_type: string | null;
      }>) {
        rawAdMap.set(r.id, {
          id: r.id,
          platform: r.platform,
          platformAdId: r.platform_ad_id,
          advertiserId: r.advertiser_id,
          firstServed: r.first_served ? new Date(r.first_served) : null,
          createdAt: new Date(r.created_at),
          spendRangeMinArs: r.spend_range_min_ars,
          spendRangeMaxArs: r.spend_range_max_ars,
          spendRangeMinUsdHistorical: r.spend_range_min_usd_historical,
          spendRangeMaxUsdHistorical: r.spend_range_max_usd_historical,
          adUrl: r.ad_url,
          bodyText: r.body_text,
          titleText: r.title_text,
          adType: r.ad_type,
        });
      }
    }

    // Consulta SQL para regiones principales de anunciantes comerciales sin leer raw_payload
    const commercialRegionsRes = await db.execute(sql`
      WITH top_commercial_advs AS (
        SELECT id
        FROM advertisers
        WHERE is_official = false
          AND (name ~* '\\y(S\\.?R\\.?L\\.?|S\\.?A\\.?S\\.?|S\\.?A\\.?|Media|Consult|Iprospect|25WATTS)\\y'
               OR coalesce(byline, '') ~* '\\y(S\\.?R\\.?L\\.?|S\\.?A\\.?S\\.?|S\\.?A\\.?|Media|Consult|Iprospect|25WATTS)\\y')
          AND name !~* '\\y(Fundaci[oó]n|Asociaci[oó]n|Sindicato|Cooperativa)\\y'
        ORDER BY spend_usd DESC
        LIMIT 15
      ),
      regions_expanded AS (
        SELECT
          r.advertiser_id,
          elem,
          count(*) as ad_count
        FROM ${LOCAL_ADS} r,
        jsonb_array_elements_text(r.geo_targeting_included) elem
        WHERE r.advertiser_id IN (SELECT id FROM top_commercial_advs)
          AND elem != 'Argentina'
        GROUP BY r.advertiser_id, elem
      )
      SELECT advertiser_id, elem, ad_count
      FROM regions_expanded
      ORDER BY advertiser_id, ad_count DESC
    `).catch(() => []);

    for (const row of commercialRegionsRes as unknown as Array<{
      advertiser_id: string;
      elem: string;
      ad_count: string | number;
    }>) {
      const norm = normalizeProvinceFromGeo(row.elem);
      if (!norm) continue;
      const list = advertiserTopRegionsMap.get(row.advertiser_id) ?? [];
      if (!list.includes(norm) && list.length < 2) {
        list.push(norm);
        advertiserTopRegionsMap.set(row.advertiser_id, list);
      }
    }

    // Consulta SQL para pauta territorial segmentada de gobiernos y gobernadores provinciales
    const provincialActorIdsList = Object.keys(PROVINCIAL_ACTORS_MAP)
      .map((id) => `'${id}'`)
      .join(', ');

    const provinceLabelValues = sql.join(
      Object.entries(PLATFORM_PROVINCE_LABELS).flatMap(([platform, labels]) =>
        Object.entries(labels).map(([label, iso]) => sql`(${platform}::text, ${label}::text, ${iso}::text)`)
      ),
      sql`, `
    );
    // Fracción de cada aviso por provincia. Meta publica el porcentaje de entrega por región (se agrega
    // dentro de la base, sin descargar raw_payload). Google no, así que solo cuentan sus avisos de una provincia.
    const adWeightsCte = sql`
      labels(platform, label, iso) AS (VALUES ${provinceLabelValues}),
      ad_weights AS (
        SELECT r.id, l.iso, sum((e->>'percentage')::float8) AS w
        FROM ${LOCAL_ADS} r
        CROSS JOIN LATERAL jsonb_array_elements(
          coalesce(r.raw_payload->'delivery_by_region', r.raw_payload->'region_distribution')
        ) e
        JOIN labels l ON l.platform = 'meta' AND l.label = e->>'region'
        WHERE r.platform = 'meta'
        GROUP BY r.id, l.iso
        UNION ALL
        SELECT r.id, min(l.iso), 1::float8
        FROM ${LOCAL_ADS} r
        CROSS JOIN LATERAL jsonb_array_elements_text(r.geo_targeting_included) g
        JOIN labels l ON l.platform = 'google' AND l.label = g
        WHERE r.platform = 'google'
        GROUP BY r.id
        HAVING count(DISTINCT l.iso) = 1
      )
    `;

    const extraterritorialSpendRes = await db.execute(sql`
      WITH ${adWeightsCte}
      SELECT
        a.entity_id,
        w.iso AS raw_region,
        sum(w.w * (coalesce(r.spend_range_min_usd_historical, 0) + coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0)) / 2) AS spend_usd,
        sum(w.w * (coalesce(r.spend_range_min_ars, 0) + coalesce(r.spend_range_max_ars, r.spend_range_min_ars, 0)) / 2) AS spend_ars
      FROM ad_weights w
      JOIN ${LOCAL_ADS} r ON r.id = w.id
      JOIN advertisers a ON r.advertiser_id = a.id
      WHERE a.entity_id IN (${sql.raw(provincialActorIdsList)})
        AND (a.is_official = true OR a.match_source = 'verified')
      GROUP BY a.entity_id, w.iso
    `).catch(() => []);

    for (const row of extraterritorialSpendRes as unknown as Array<{
      entity_id: string;
      raw_region: string;
      spend_usd: string | number;
      spend_ars: string | number;
    }>) {
      extraterritorialSpendRows.push({
        entity_id: row.entity_id,
        raw_region: row.raw_region,
        spend_usd: parseFloat(String(row.spend_usd || '0')),
        spend_ars: parseFloat(String(row.spend_ars || '0')),
      });
    }

    // Gasto por anunciante y ventana según la fecha de inicio de cada aviso
    const advertiserWindowRes = await db.execute(sql`
      SELECT
        r.advertiser_id,
        w.days,
        count(*)::int AS ad_count,
        sum(coalesce(r.spend_range_min_ars, 0))::float8 AS ars_min,
        sum(coalesce(r.spend_range_max_ars, r.spend_range_min_ars, 0))::float8 AS ars_max,
        sum(coalesce(r.spend_range_min_usd_historical, 0))::float8 AS usd_min,
        sum(coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0))::float8 AS usd_max
      FROM ${LOCAL_ADS} r
      JOIN (VALUES (7), (30), (90), (NULL::int)) AS w(days)
        ON w.days IS NULL OR coalesce(r.first_served, r.created_at) >= NOW() - make_interval(days => w.days)
      GROUP BY r.advertiser_id, w.days
    `);
    for (const row of advertiserWindowRes as unknown as Array<
      AdvertiserWindowSpend & { advertiser_id: string; days: number | null }
    >) {
      advertiserWindowSpend.set(`${row.advertiser_id}|${row.days}`, row);
    }
    // advertisers.spend_* guarda la suma de los topes de cada rango: se usa el punto medio de los avisos
    advertisers = advertisers
      .filter((a) => a.platform !== 'meta' || a.matchSource === 'verified' || advertiserWindowSpend.has(`${a.id}|null`))
      .map((a) => {
      const t = advertiserWindowSpend.get(`${a.id}|null`);
      return {
        ...a,
        spendArs: String(t ? (t.ars_min + t.ars_max) / 2 : 0),
        spendUsd: String(t ? (t.usd_min + t.usd_max) / 2 : 0),
      };
    });

    // Fichas por cuenta: serie mensual, financiadores declarados y avisos de mayor gasto
    const spendSums = sql.raw(`
        count(*)::int AS ad_count,
        sum(coalesce(r.spend_range_min_ars, 0))::float8 AS ars_min,
        sum(coalesce(r.spend_range_max_ars, r.spend_range_min_ars, 0))::float8 AS ars_max,
        sum(coalesce(r.spend_range_min_usd_historical, 0))::float8 AS usd_min,
        sum(coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0))::float8 AS usd_max`);
    const accountIds = JSON.stringify(
      advertisers.filter((a) => parseFloat(a.spendUsd ?? '0') >= ACCOUNT_PAGE_MIN_USD).map((a) => a.id)
    );
    const accountFilter = sql`r.advertiser_id IN (SELECT jsonb_array_elements_text(${accountIds}::jsonb))`;
    accountMonthRows.push(
      ...((await db.execute(sql`
        SELECT r.advertiser_id, to_char(coalesce(r.first_served, r.created_at), 'YYYY-MM') AS month,
          min(r.first_served)::date::text AS first_ad, max(r.first_served)::date::text AS last_ad, ${spendSums}
        FROM ${LOCAL_ADS} r
        WHERE ${accountFilter}
        GROUP BY 1, 2
      `)) as unknown as AccountMonthRow[])
    );
    accountFunderRows.push(
      ...((await db.execute(sql`
        SELECT r.advertiser_id, nullif(trim(r.raw_payload->>'bylines'), '') AS name, ${spendSums}
        FROM ${LOCAL_ADS} r
        WHERE r.platform = 'meta' AND ${accountFilter}
        GROUP BY 1, 2
      `)) as unknown as AccountFunderRow[])
    );
    accountAdRows.push(
      ...((await db.execute(sql`
        WITH grouped AS (
          -- Los avisos con el mismo texto cuentan como uno, representado por el de mayor gasto
          SELECT r.advertiser_id,
            (array_agg(r.id ORDER BY coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0) DESC, r.id))[1] AS id,
            min(r.first_served)::date::text AS date, ${spendSums}
          FROM ${LOCAL_ADS} r
          WHERE ${accountFilter}
          GROUP BY r.advertiser_id, coalesce(r.creative_hash, r.id)
        ), ranked AS (
          SELECT *, row_number() OVER (PARTITION BY advertiser_id ORDER BY usd_min + usd_max DESC, id) AS position
          FROM grouped
        )
        SELECT k.id, k.advertiser_id, k.date, k.ad_count, k.ars_min, k.ars_max, k.usd_min, k.usd_max,
          r.platform_ad_id, r.ad_url, left(coalesce(nullif(trim(r.body_text), ''), r.title_text), 280) AS text
        FROM ranked k JOIN raw_ads r ON r.id = k.id
        WHERE k.position <= ${ACCOUNT_TOP_ADS}
      `)) as unknown as AccountAdRow[])
    );

    // Gasto por provincia ponderado; lo que no se puede asignar queda con province_id null
    const provinceSpendRes = await db.execute(sql`
      WITH ${adWeightsCte},
      ad_shares AS (
        SELECT id, iso, w FROM ad_weights
        UNION ALL
        SELECT r.id, NULL, greatest(0, 1 - coalesce(sum(a.w), 0))
        FROM ${LOCAL_ADS} r
        LEFT JOIN ad_weights a ON a.id = r.id
        GROUP BY r.id
      )
      SELECT
        s.iso AS province_id,
        w.days AS window_days,
        sum(coalesce(r.spend_range_min_ars, 0) * s.w)::float8 AS ars_min,
        sum(coalesce(r.spend_range_max_ars, r.spend_range_min_ars, 0) * s.w)::float8 AS ars_max,
        sum(coalesce(r.spend_range_min_usd_historical, 0) * s.w)::float8 AS usd_min,
        sum(coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0) * s.w)::float8 AS usd_max
      FROM ${LOCAL_ADS} r
      JOIN ad_shares s ON s.id = r.id
      JOIN (VALUES (7), (30), (90), (NULL::int)) AS w(days)
        ON w.days IS NULL OR coalesce(r.first_served, r.created_at) >= NOW() - make_interval(days => w.days)
      GROUP BY s.iso, w.days
    `);
    provinceSpendRows.push(...(provinceSpendRes as unknown as ProvinceSpendRow[]));

    // Financiador que cada aviso de Meta declara, comparado con el nombre de la página
    const normalizedName = (column: string) =>
      sql.raw(`regexp_replace(translate(lower(coalesce(${column}, '')), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]', '', 'g')`);
    const funderRes = await db.execute(sql`
      WITH signed AS (
        SELECT r.*, CASE
          WHEN a.match_source = 'verified' THEN 'identified'
          WHEN ${normalizedName("r.raw_payload->>'bylines'")} = '' THEN 'undeclared'
          WHEN ${normalizedName("r.raw_payload->>'bylines'")} = ${normalizedName('a.name')} THEN 'own_name'
          ELSE 'other_name'
        END AS kind
        FROM ${LOCAL_ADS} r JOIN advertisers a ON a.id = r.advertiser_id
        WHERE r.platform = 'meta'
      )
      SELECT
        s.kind,
        w.days AS window_days,
        count(*)::int AS ad_count,
        count(DISTINCT s.advertiser_id)::int AS account_count,
        sum(coalesce(s.spend_range_min_ars, 0))::float8 AS ars_min,
        sum(coalesce(s.spend_range_max_ars, s.spend_range_min_ars, 0))::float8 AS ars_max,
        sum(coalesce(s.spend_range_min_usd_historical, 0))::float8 AS usd_min,
        sum(coalesce(s.spend_range_max_usd_historical, s.spend_range_min_usd_historical, 0))::float8 AS usd_max
      FROM signed s
      JOIN (VALUES (7), (30), (90), (NULL::int)) AS w(days)
        ON w.days IS NULL OR coalesce(s.first_served, s.created_at) >= NOW() - make_interval(days => w.days)
      GROUP BY s.kind, w.days
    `);
    funderRows.push(...(funderRes as unknown as FunderRow[]));

    // Consulta SQL para muestra textual limpia de firmas de encuestas y sondeos
    const pollsterQuotesRes = await db.execute(sql`
      WITH pollster_advs AS (
        SELECT id
        FROM advertisers
        WHERE (name ~* '\\y(encuest|opini[oó]n|survea|consultora|sondeo)\\y'
               OR coalesce(byline, '') ~* '\\y(encuest|opini[oó]n|survea|consultora|sondeo)\\y')
          AND is_official = false
        ORDER BY spend_usd DESC
        LIMIT 20
      )
      SELECT DISTINCT ON (r.advertiser_id)
        r.advertiser_id,
        COALESCE(r.body_text, r.title_text) AS sample_quote
      FROM ${LOCAL_ADS} r
      WHERE r.advertiser_id IN (SELECT id FROM pollster_advs)
        AND (r.body_text IS NOT NULL OR r.title_text IS NOT NULL)
    `).catch(() => []);

    for (const row of pollsterQuotesRes as unknown as Array<{
      advertiser_id: string;
      sample_quote: string | null;
    }>) {
      if (row.advertiser_id && row.sample_quote) {
        pollsterSampleQuotesMap.set(row.advertiser_id, row.sample_quote);
      }
    }
  } catch (err: unknown) {
    const errorObj = err as { code?: string; message?: string };
    if (errorObj?.code === '53000' || String(errorObj?.message).includes('exceeded the quota')) {
      console.warn('⚠️ Neon PostgreSQL cuota excedida (SQLSTATE 53000). Actualizando clusters.json existente con ordenamiento e is_official...');
      await updateExistingClustersData();
      return;
    }
    throw err;
  }

  console.log(
    `Cargados: ${advertisers.length} anunciantes, ${rawAdMap.size} anuncios clasificados (de ${creativeCounts.total_creatives} totales), ${classifications.length} clasificaciones.`
  );

  // Se omiten los avisos fuera del período publicado y los retirados por Meta,
  // que ya no muestran su texto: su postura no se puede auditar
  classifications = classifications.filter((c) => {
    const ad = rawAdMap.get(c.rawAdId);
    return ad !== undefined && !isPlatformBoilerplateText(ad.bodyText);
  });

  const advMap = new Map<string, typeof advertisers[0]>();
  for (const a of advertisers) {
    advMap.set(a.id, a);
  }

  // 3. Helper to aggregate stats for a time window
  function computeWindowData(windowDays: number | null): WindowDataSet {
    const cutoffDate = windowDays !== null ? new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000) : null;

    // Creatividades precalculadas desde PostgreSQL sin descargar raw_ads
    const windowCreativesCount =
      windowDays === 7
        ? creativeCounts.creatives_7d
        : windowDays === 30
          ? creativeCounts.creatives_30d
          : windowDays === 90
            ? creativeCounts.creatives_90d
            : creativeCounts.total_creatives;

    // Stats
    let spendArsMin = 0;
    let spendArsMax = 0;
    let spendArsMid = 0;
    let spendUsdMin = 0;
    let spendUsdMax = 0;
    let spendUsdMid = 0;
    let unverifiedArsMid = 0;
    let unverifiedUsdMid = 0;
    const unverifiedKinds = new Map<OutsideKind, { ars: number; usd: number }>();

    let windowAds = 0;

    for (const adv of advertisers) {
      const spend = getAdvertiserSpend(adv.id, windowDays, advertiserWindowSpend);
      if (!spend) continue;

      spendArsMid += spend.ars;
      spendArsMin += spend.minArs;
      spendArsMax += spend.maxArs;
      spendUsdMid += spend.usd;
      spendUsdMin += spend.minUsd;
      spendUsdMax += spend.maxUsd;
      windowAds += spend.adCount;

      if (adv.matchSource !== 'verified') {
        unverifiedArsMid += spend.ars;
        unverifiedUsdMid += spend.usd;
        const kind = outsideKind(adv) ?? 'unreviewed';
        const sum = unverifiedKinds.get(kind) ?? { ars: 0, usd: 0 };
        unverifiedKinds.set(kind, { ars: sum.ars + spend.ars, usd: sum.usd + spend.usd });
      }
    }

    const stats: TimeWindowStats = {
      spend_ars_min: Math.round(spendArsMin),
      spend_ars_max: Math.round(spendArsMax),
      spend_ars_midpoint: Math.round(spendArsMid),
      spend_usd_min: Math.round(spendUsdMin),
      spend_usd_max: Math.round(spendUsdMax),
      spend_usd_midpoint: Math.round(spendUsdMid),
      unverified_spend_ars_midpoint: Math.round(unverifiedArsMid),
      unverified_spend_usd_midpoint: Math.round(unverifiedUsdMid),
      unverified_kinds: [...unverifiedKinds]
        .map(([kind, sum]) => ({ kind, ars_midpoint: Math.round(sum.ars), usd_midpoint: Math.round(sum.usd) }))
        .sort((a, b) => b.usd_midpoint - a.usd_midpoint),
      total_ads: windowAds, // Universo total reportado en plataformas en esa ventana
      total_creatives: windowCreativesCount, // Creatividades auditadas con texto
    };

    // 4. Consolidate Political Category (Spaces & Candidates rollup)
    const politicalConsolidated = new Map<string, TopAdvertiser>();
    const mediaList: TopAdvertiser[] = [];
    const stateOrgList: TopAdvertiser[] = [];
    const unverifiedList: TopAdvertiser[] = [];

    for (const adv of advertisers) {
      const spend = getAdvertiserSpend(adv.id, windowDays, advertiserWindowSpend);
      if (!spend) continue;
      const { minArs, maxArs, ars, minUsd, maxUsd, usd, adCount } = spend;

      const ent = adv.entityId ? entityMap.get(adv.entityId) : null;
      const isPolitical =
        (ent && ['party', 'coalition', 'person'].includes(ent.type)) ||
        adv.inferredType === 'party';

      if (isPolitical) {
        // Rollup to parent space if exists
        const targetSpaceId = ent?.parent_entity_id ? ent.parent_entity_id : (adv.entityId ?? adv.id);
        const parentEntity = ent?.parent_entity_id ? entityMap.get(ent.parent_entity_id) : null;
        const spaceName = parentEntity ? parentEntity.name : (ent ? ent.name : adv.name);

        const existing = politicalConsolidated.get(targetSpaceId);
        if (existing) {
          existing.spend_ars_min += minArs;
          existing.spend_ars_max += maxArs;
          existing.spend_ars_midpoint += ars;
          existing.spend_usd_min += minUsd;
          existing.spend_usd_max += maxUsd;
          existing.spend_usd_midpoint += usd;
          existing.ad_count += adCount;
        } else {
          politicalConsolidated.set(targetSpaceId, {
            id: targetSpaceId,
            name: spaceName,
            spend_ars_min: minArs,
            spend_ars_max: maxArs,
            spend_ars_midpoint: ars,
            spend_usd_min: minUsd,
            spend_usd_max: maxUsd,
            spend_usd_midpoint: usd,
            ad_count: adCount,
            entity_id: targetSpaceId,
            match_source: adv.matchSource,
            platform: adv.platform,
            official_url: getTransparencyUrl(adv.platform, adv.platformId),
          });
        }
      } else if (
        adv.inferredType === 'media' ||
        ent?.type === 'media' ||
        (adv.matchSource === 'verified' && ent && ['agency', 'organization'].includes(ent.type))
      ) {
        mediaList.push({
          id: adv.id,
          name: ent && ent.type !== 'media' && ent.name !== adv.name.trim() ? `${ent.name} (${adv.name.trim()})` : adv.name,
          spend_ars_min: minArs,
          spend_ars_max: maxArs,
          spend_ars_midpoint: ars,
          spend_usd_min: minUsd,
          spend_usd_max: maxUsd,
          spend_usd_midpoint: usd,
          ad_count: adCount,
          entity_id: adv.entityId,
          match_source: adv.matchSource,
          platform: adv.platform,
          official_url: getTransparencyUrl(adv.platform, adv.platformId),
        });
      } else if (adv.inferredType === 'state_org' || (ent && ['state_org', 'government'].includes(ent.type))) {
        stateOrgList.push({
          id: adv.id,
          name: adv.name,
          spend_ars_min: minArs,
          spend_ars_max: maxArs,
          spend_ars_midpoint: ars,
          spend_usd_min: minUsd,
          spend_usd_max: maxUsd,
          spend_usd_midpoint: usd,
          ad_count: adCount,
          entity_id: adv.entityId,
          match_source: adv.matchSource,
          platform: adv.platform,
          official_url: getTransparencyUrl(adv.platform, adv.platformId),
        });
      } else {
        unverifiedList.push({
          id: adv.id,
          name: ent && ent.name !== adv.name.trim() ? `${ent.name} (${adv.name.trim()})` : adv.name,
          spend_ars_min: minArs,
          spend_ars_max: maxArs,
          spend_ars_midpoint: ars,
          spend_usd_min: minUsd,
          spend_usd_max: maxUsd,
          spend_usd_midpoint: usd,
          ad_count: adCount,
          entity_id: adv.entityId,
          match_source: adv.matchSource,
          platform: adv.platform,
          official_url: getTransparencyUrl(adv.platform, adv.platformId),
          kind: outsideKind(adv),
        });
      }
    }

    const sortAndSlice = (list: TopAdvertiser[]) =>
      list
        .map((item) => ({
          ...item,
          spend_ars_min: Math.round(item.spend_ars_min),
          spend_ars_max: Math.round(item.spend_ars_max),
          spend_ars_midpoint: Math.round(item.spend_ars_midpoint),
          spend_usd_min: Math.round(item.spend_usd_min),
          spend_usd_max: Math.round(item.spend_usd_max),
          spend_usd_midpoint: Math.round(item.spend_usd_midpoint),
        }))
        .sort((a, b) => b.spend_usd_midpoint - a.spend_usd_midpoint)
        .slice(0, 10);

    // 5. Pauta de terceros por actor: solo clasificaciones con actor del catálogo
    const thirdPartyAds: ThirdPartyAd[] = [];
    for (const c of classifications) {
      const ad = c.entityId ? rawAdMap.get(c.rawAdId) : undefined;
      if (!c.entityId || !ad) continue;
      if (cutoffDate && new Date(ad.firstServed ?? ad.createdAt) < cutoffDate) continue;
      thirdPartyAds.push({
        entity_id: c.entityId,
        advertiser_entity_id: advMap.get(ad.advertiserId)?.entityId ?? null,
        stance: c.stance,
        focus: readNeutralFocus(c.metadata, c.entityId),
        ...adSpend(ad),
      });
    }

    return {
      stats,
      top_advertisers: {
        political: sortAndSlice(Array.from(politicalConsolidated.values())),
        media: sortAndSlice(mediaList),
        state_org: sortAndSlice(stateOrgList),
        unverified: sortAndSlice(unverifiedList),
      },
      third_party_actors: computeThirdPartyActors(thirdPartyAds, entityMap),
      funders: computeFunders(funderRows, windowDays),
    };
  }

  // Precalculate for all 4 windows
  const data7d = computeWindowData(7);
  const data30d = computeWindowData(30);
  const data90d = computeWindowData(90);
  const dataAll = computeWindowData(null);

  const overviewData: OverviewData = {
    last_updated: nowIso,
    windows: {
      '7d': data7d.stats,
      '30d': data30d.stats,
      '90d': data90d.stats,
      'all': dataAll.stats,
    },
    by_window: {
      '7d': data7d,
      '30d': data30d,
      '90d': data90d,
      'all': dataAll,
    },
    top_advertisers: dataAll.top_advertisers,
    third_party_actors: dataAll.third_party_actors,
    funders: dataAll.funders,
  };

  const validatedOverview = OverviewSchema.parse(overviewData);

  const classifiedAdIds = new Set(classifications.map((c) => c.rawAdId));
  const computeCoverage = (windowDays: number | null, stats: TimeWindowStats): ClassificationCoverage => {
    const cutoff = windowDays !== null ? now.getTime() - windowDays * 24 * 60 * 60 * 1000 : null;
    let classifiedAds = 0;
    let classifiedUsd = 0;
    for (const id of classifiedAdIds) {
      const ad = rawAdMap.get(id);
      if (!ad || (cutoff !== null && (ad.firstServed ?? ad.createdAt).getTime() < cutoff)) continue;
      const min = parseFloat(ad.spendRangeMinUsdHistorical || '0');
      classifiedAds += 1;
      classifiedUsd += (min + parseFloat(ad.spendRangeMaxUsdHistorical || String(min))) / 2;
    }
    const metaUsd = advertisers
      .filter((a) => a.platform === 'meta')
      .reduce((acc, a) => acc + (getAdvertiserSpend(a.id, windowDays, advertiserWindowSpend)?.usd ?? 0), 0);
    return {
      classified_ads: classifiedAds,
      total_ads: stats.total_ads,
      classified_usd: Math.round(classifiedUsd),
      meta_usd: Math.round(metaUsd),
      total_usd: stats.spend_usd_midpoint,
    };
  };
  const coverage = {
    '7d': computeCoverage(7, data7d.stats),
    '30d': computeCoverage(30, data30d.stats),
    '90d': computeCoverage(90, data90d.stats),
    'all': computeCoverage(null, dataAll.stats),
  };

  const extraterritorialSpend = computeExtraterritorialSpend({
    entities: rawEntities,
    targetSpendRows: extraterritorialSpendRows,
  });

  const emergingUnlistedTargets = computeEmergingUnlistedTargets({
    classifications,
    rawAdMap,
    advMap,
  });

  const paidPollsters = computePaidPollsters({
    advertisers,
    classifications,
    rawAdMap,
    pollsterQuotesMap: pollsterSampleQuotesMap,
  });

  const finalOverview = {
    ...validatedOverview,
    monthly_series: monthlySeries,
    classification_coverage: coverage,
    platform_start: platformStart,
    // Sin publicar hasta ponderar por provincia: el reparto en partes iguales no es confiable
    extraterritorial_spend: PUBLISH_EXTRATERRITORIAL ? extraterritorialSpend : [],
    emerging_unlisted_targets: emergingUnlistedTargets,
    paid_pollsters: paidPollsters,
  };

  const provAll = computeProvinceSpend(provinceSpendRows, null);
  const prov90d = computeProvinceSpend(provinceSpendRows, 90);
  const prov30d = computeProvinceSpend(provinceSpendRows, 30);
  const prov7d = computeProvinceSpend(provinceSpendRows, 7);

  const problems = findPublishProblems({
    windows: overviewData.windows,
    provinces: { '7d': prov7d, '30d': prov30d, '90d': prov90d, 'all': provAll },
    coverage,
  });
  if (problems.length > 0) {
    throw new Error(`Control de publicación: ${problems.join('; ')}`);
  }

  await fs.writeFile(
    path.join(GENERATED_DIR, 'overview.json'),
    stringifyPublicJson(finalOverview)
  );

  // 6. Provinces Data with by_window support
  console.log('Procesando datos geográficos de provincias para las 24 jurisdicciones...');
  const provincesData: ProvincesData = {
    last_updated: nowIso,
    provinces: provAll.provinces,
    by_window: {
      '7d': { provinces: prov7d.provinces },
      '30d': { provinces: prov30d.provinces },
      '90d': { provinces: prov90d.provinces },
      'all': { provinces: provAll.provinces },
    },
  };
  const finalProvinces = {
    ...ProvincesSchema.parse(provincesData),
    unallocated_spend: {
      '7d': prov7d.unallocated,
      '30d': prov30d.unallocated,
      '90d': prov90d.unallocated,
      'all': provAll.unallocated,
    },
    // Sin publicar hasta ponderar por provincia: el reparto en partes iguales no es confiable
    extraterritorial_spend: PUBLISH_EXTRATERRITORIAL ? extraterritorialSpend : [],
  };
  await fs.writeFile(
    path.join(GENERATED_DIR, 'provinces.json'),
    stringifyPublicJson(finalProvinces)
  );

  // 7. Clusters Data & Unverified Top 20 per window
  function computeUnverifiedForWindow(windowDays: number | null): TopAdvertiser[] {
    return advertisers
      .filter((a) => a.matchSource !== 'verified')
      .flatMap((adv) => {
        const spend = getAdvertiserSpend(adv.id, windowDays, advertiserWindowSpend);
        if (!spend) return [];
        return [{
          id: adv.id,
          name: adv.name,
          spend_ars_min: Math.round(spend.minArs),
          spend_ars_max: Math.round(spend.maxArs),
          spend_ars_midpoint: Math.round(spend.ars),
          spend_usd_min: Math.round(spend.minUsd),
          spend_usd_max: Math.round(spend.maxUsd),
          spend_usd_midpoint: Math.round(spend.usd),
          ad_count: spend.adCount,
          entity_id: adv.entityId,
          match_source: adv.matchSource,
          platform: adv.platform,
          official_url: getTransparencyUrl(adv.platform, adv.platformId),
          kind: outsideKind(adv),
        }];
      })
      .sort((a, b) => b.spend_usd_midpoint - a.spend_usd_midpoint)
      .slice(0, 20);
  }

  const unverifiedAll = computeUnverifiedForWindow(null);
  const unverified90d = computeUnverifiedForWindow(90);
  const unverified30d = computeUnverifiedForWindow(30);
  const unverified7d = computeUnverifiedForWindow(7);

  const clusterItemsA: ClustersData['layer_a'] = clusters
    .filter((c) => c.id.startsWith('cluster:hard:'))
    .map((c) => {
      const ent = c.entityId ? entityMap.get(c.entityId) : null;
      const entityName = ent ? ent.name : (c.entityId ?? null);

      const members = clusterMembers
        .filter((m) => m.clusterId === c.id)
        .map((m) => {
          const adv = advMap.get(m.advertiserId);
          return {
            advertiser_id: m.advertiserId,
            name: adv?.name ?? m.advertiserId,
            similarity_score: parseFloat(m.confidence || '1'),
            reason: m.reason,
            spend_ars_midpoint: Math.round(parseFloat(adv?.spendArs || '0')),
            spend_usd_midpoint: Math.round(parseFloat(adv?.spendUsd || '0')),
            is_official: adv?.isOfficial ?? false,
          };
        })
        .sort((a, b) => b.spend_usd_midpoint - a.spend_usd_midpoint);

      const label = generateDescriptiveClusterLabel(
        {
          id: c.id,
          label: c.name,
          primary_stance: null,
          metrics: c.entityId ? { entity_id: c.entityId, entity_name: entityName } : null,
          members,
        },
        'a'
      );

      return {
        id: c.id,
        label,
        primary_stance: null,
        metrics: c.entityId
          ? {
              entity_id: c.entityId,
              entity_name: entityName,
              evidence: c.description,
            }
          : { evidence: c.description },
        members,
      };
    })
    .sort((a, b) => {
      const sumA = a.members.reduce((acc, m) => acc + m.spend_usd_midpoint, 0);
      const sumB = b.members.reduce((acc, m) => acc + m.spend_usd_midpoint, 0);
      return sumB - sumA;
    });

  const clusterItemsC: ClustersData['layer_c'] = clusters
    .filter((c) => !c.id.startsWith('cluster:hard:'))
    .map((c) => {
      const ent = c.entityId ? entityMap.get(c.entityId) : null;
      const entityName = ent ? ent.name : (c.entityId ?? null);

      const members = clusterMembers
        .filter((m) => m.clusterId === c.id)
        .map((m) => {
          const adv = advMap.get(m.advertiserId);
          return {
            advertiser_id: m.advertiserId,
            name: adv?.name ?? m.advertiserId,
            similarity_score: parseFloat(m.confidence || '0.85'),
            reason: m.reason,
            spend_ars_midpoint: Math.round(parseFloat(adv?.spendArs || '0')),
            spend_usd_midpoint: Math.round(parseFloat(adv?.spendUsd || '0')),
            is_official: adv?.isOfficial ?? false,
          };
        })
        .sort((a, b) => b.spend_usd_midpoint - a.spend_usd_midpoint);

      const desc = c.description || '';
      const cName = c.name || '';
      const stance: 'for' | 'against' | 'neutral' =
        desc.includes('(for)') || cName.includes('a favor')
          ? 'for'
          : desc.includes('(against)') || cName.includes('en contra') || cName.includes('contra')
          ? 'against'
          : 'neutral';

      const label = generateDescriptiveClusterLabel(
        {
          id: c.id,
          label: c.name,
          description: c.description,
          primary_stance: stance,
          metrics: c.entityId ? { entity_id: c.entityId, entity_name: entityName } : null,
          members,
        },
        'c'
      );

      return {
        id: c.id,
        label,
        primary_stance: stance,
        metrics: c.entityId
          ? {
              entity_id: c.entityId,
              entity_name: entityName,
            }
          : null,
        members,
      };
    });

  const commercialIntermediaries = computeCommercialIntermediaries({
    advertisers,
    advertiserTopRegionsMap,
    spendRanges: advertiserWindowSpend,
  });

  const clustersData: ClustersData = {
    last_updated: nowIso,
    layer_a: clusterItemsA,
    layer_c: clusterItemsC,
    stance_groups: buildStanceGroups(
      classifications.flatMap((c) => {
        const ad = c.entityId ? rawAdMap.get(c.rawAdId) : undefined;
        const adv = ad ? advMap.get(ad.advertiserId) : undefined;
        if (!c.entityId || !ad || !adv) return [];
        const metadata = c.metadata as { evidenceQuote?: string; modelVersion?: string } | null;
        return [{
          ad_id: c.rawAdId,
          url: getAdSnapshotUrl(ad.platform, ad.platformAdId, ad.adUrl),
          entity_id: c.entityId,
          stance: c.stance,
          quote: metadata?.evidenceQuote || null,
          model_version: metadata?.modelVersion ?? null,
          account: { id: adv.id, name: adv.name, entity_id: adv.entityId, is_official: adv.isOfficial },
          ...adSpend(ad),
        }];
      }),
      entityMap
    ),
    unverified_top_20: unverifiedAll,
    by_window: {
      '7d': { unverified_top_20: unverified7d },
      '30d': { unverified_top_20: unverified30d },
      '90d': { unverified_top_20: unverified90d },
      'all': { unverified_top_20: unverifiedAll },
    },
  };

  const finalClusters = {
    ...ClustersSchema.parse(clustersData),
    commercial_intermediaries: commercialIntermediaries,
    emerging_unlisted_targets: emergingUnlistedTargets,
    paid_pollsters: paidPollsters,
  };

  await fs.writeFile(
    path.join(GENERATED_DIR, 'clusters.json'),
    stringifyPublicJson(finalClusters)
  );

  // 8. Meta Stats
  const metaStatsData: MetaStatsData = {
    last_updated: nowIso,
    total_creatives: creativeCounts.total_creatives,
    models_used: ['anthropic/claude-haiku-5.5', 'google/gemini-2.5-flash-lite'],
  };
  await fs.writeFile(
    path.join(GENERATED_DIR, 'meta.json'),
    stringifyPublicJson(MetaStatsSchema.parse(metaStatsData))
  );

  // Fichas por cuenta anunciante
  const accountDetails = buildAccounts({
    accounts: advertisers.map((a) => ({
      id: a.id,
      platform: a.platform === 'google' ? 'google' : 'meta',
      platformId: a.platformId,
      name: a.name,
      entityId: a.entityId,
      verified: a.isOfficial || a.matchSource === 'verified',
      kind: a.entityId ? undefined : reviewedAccounts[a.id],
      shown: shownAds(a.id),
    })),
    entityNames: new Map(rawEntities.map((e) => [e.id, e.name])),
    months: accountMonthRows,
    funders: accountFunderRows,
    ads: accountAdRows,
    readings: classifications.flatMap((c) => {
      const ad = rawAdMap.get(c.rawAdId);
      if (!ad) return [];
      const metadata = c.metadata as {
        evidenceQuote?: string;
        modelVersion?: string;
        targets?: Array<{ entity_id?: string; stance?: string; focus?: { evidence?: string; modelVersion?: string } }>;
      } | null;
      const focus = c.entityId ? readNeutralFocus(c.metadata, c.entityId) : null;
      const focusDetail = focus
        ? metadata?.targets?.find((t) => t.entity_id === c.entityId && t.stance === 'neutral')?.focus
        : undefined;
      return [{
        ad_id: c.rawAdId,
        advertiser_id: ad.advertiserId,
        entity_id: c.entityId,
        stance: c.stance,
        focus,
        quote: focusDetail?.evidence ?? metadata?.evidenceQuote ?? null,
        model_version: focusDetail?.modelVersion ?? metadata?.modelVersion ?? null,
        ...adSpend(ad),
      }];
    }),
  });
  const accountProblems = findAccountProblems(accountDetails);
  if (accountProblems.length > 0) {
    throw new Error(`No se publica, las fichas de cuentas se contradicen:\n- ${accountProblems.slice(0, 20).join('\n- ')}`);
  }
  await fs.writeFile(path.join(GENERATED_DIR, 'accounts.json'), stringifyPublicJson(accountDetails));
  console.log(`Generadas ${accountDetails.length} fichas de cuentas (desde USD ${ACCOUNT_PAGE_MIN_USD}).`);

  const today = nowIso.slice(0, 10);
  const weekly = await buildWeeklyData(db, entityMap, reviewedAccounts, nowIso, completeWeeks(today));
  await fs.writeFile(path.join(GENERATED_DIR, 'weekly.json'), stringifyPublicJson(weekly));

  const periods = (JSON.parse(await fs.readFile(PERIODS_JSON_PATH, 'utf-8')) as Period[]).filter(
    (p) => p.published || process.env.PREVIEW_PERIODS === '1'
  );
  const periodData: Record<string, { name: string; data: unknown }> = {};
  for (const period of periods) {
    const weeks = weeksBetween(period.start, period.end, today);
    if (weeks.length === 0) continue;
    periodData[period.id] = { name: period.name, data: await buildWeeklyData(db, entityMap, reviewedAccounts, nowIso, weeks, period) };
  }
  await fs.writeFile(path.join(GENERATED_DIR, 'weekly-periods.json'), stringifyPublicJson(periodData));

  // 9. Entity Detail JSONs with by_window support and linked third-party activity
  console.log(`Generando fichas para ${rawEntities.length} entidades con soporte multi-ventana y multi-moneda...`);

  for (const entity of rawEntities) {
    const parentEntity = entity.parent_entity_id ? entityMap.get(entity.parent_entity_id) : null;

    const entityAdvList = advertisers.filter(
      (a) => a.entityId === entity.id && (a.matchSource === 'verified' || a.isOfficial)
    );
    const entityClassifications = classifications.filter((c) => c.entityId === entity.id);

    const isThirdParty = (ad: { advertiserId: string }) =>
      isThirdPartySpend(advMap.get(ad.advertiserId)?.entityId, entity.id, (id) => entityMap.get(id));
    const stanceKey = (stance: string | null) => (stance === 'for' || stance === 'against' ? stance : 'neutral');

    function computeEntityWindowMetrics(windowDays: number | null) {
      const cutoffDate = windowDays !== null ? new Date(now.getTime() - windowDays * 24 * 60 * 60 * 1000) : null;

      const own = { ...NO_SPEND };
      for (const a of entityAdvList) {
        const t = advertiserWindowSpend.get(`${a.id}|${windowDays}`);
        if (!t) continue;
        own.ars_min += t.ars_min;
        own.ars_max += t.ars_max;
        own.usd_min += t.usd_min;
        own.usd_max += t.usd_max;
      }

      const third = { for: { ...NO_SPEND }, against: { ...NO_SPEND }, neutral: { ...NO_SPEND } };

      const matchingClasses = entityClassifications.filter((c) => {
        if (!cutoffDate) return true;
        const ad = rawAdMap.get(c.rawAdId);
        const adDate = ad?.firstServed ?? ad?.createdAt;
        return adDate ? new Date(adDate) >= cutoffDate : true;
      });

      for (const c of matchingClasses) {
        const ad = rawAdMap.get(c.rawAdId);
        if (!ad || !isThirdParty(ad)) continue;
        const spend = adSpend(ad);
        const bucket = third[stanceKey(c.stance)];
        bucket.ars_min += spend.ars_min;
        bucket.ars_max += spend.ars_max;
        bucket.usd_min += spend.usd_min;
        bucket.usd_max += spend.usd_max;
      }

      const topAdsWindow = matchingClasses
        .slice(0, 5)
        .map((c) => {
          const ad = rawAdMap.get(c.rawAdId);
          const minArs = parseFloat(ad?.spendRangeMinArs || '0');
          const maxArs = parseFloat(ad?.spendRangeMaxArs || String(minArs));
          const minUsd = parseFloat(ad?.spendRangeMinUsdHistorical || '0');
          const maxUsd = parseFloat(ad?.spendRangeMaxUsdHistorical || String(minUsd));
          const metaObj = c.metadata as { evidenceQuote?: string; modelVersion?: string } | null;

          const adv = ad ? advMap.get(ad.advertiserId) : null;

          return {
            id: c.rawAdId,
            advertiser_name: adv?.name ?? (c.stance === 'for' ? entity.name : 'Anunciante no verificado'),
            is_official: adv?.isOfficial ?? (c.stance === 'for'),
            platform: (ad?.platform ?? 'meta') as 'google' | 'meta',
            snapshot_url: getAdSnapshotUrl(ad?.platform ?? 'meta', ad?.platformAdId ?? c.rawAdId, ad?.adUrl),
            evidence_quote: metaObj?.evidenceQuote ?? (ad?.bodyText ? ad.bodyText.slice(0, 160) : null),
            spend_ars_min: Math.round(minArs),
            spend_ars_max: Math.round(maxArs),
            spend_ars_midpoint: Math.round((minArs + maxArs) / 2),
            spend_usd_min: Math.round(minUsd),
            spend_usd_max: Math.round(maxUsd),
            spend_usd_midpoint: Math.round((minUsd + maxUsd) / 2),
            stance: c.stance as 'for' | 'against' | 'neutral',
            format: ad?.adType ?? 'TEXT',
            category: c.tone ?? 'other',
            model_version: metaObj?.modelVersion ?? null,
          };
        });

      return {
        kpis: {
          own_official_spend: toRangeValues(own),
          third_party_for: toRangeValues(third.for),
          third_party_against: toRangeValues(third.against),
          third_party_neutral: toRangeValues(third.neutral),
        },
        top_ads: topAdsWindow,
      };
    }

    const window7d = computeEntityWindowMetrics(7);
    const window30d = computeEntityWindowMetrics(30);
    const window90d = computeEntityWindowMetrics(90);
    const windowAll = computeEntityWindowMetrics(null);

    // Platform breakdown summing ALL linked activity: own + third party for + third party against
    let totalMetaArs = 0;
    let totalMetaUsd = 0;
    let totalGoogleArs = 0;
    let totalGoogleUsd = 0;

    // 1. Own spend from SQL platform breakdown or advertiser table
    const platformAgg = entityPlatformMap.get(entity.id);
    if (platformAgg && (platformAgg.metaArs > 0 || platformAgg.googleArs > 0)) {
      totalMetaArs += platformAgg.metaArs;
      totalMetaUsd += platformAgg.metaUsd;
      totalGoogleArs += platformAgg.googleArs;
      totalGoogleUsd += platformAgg.googleUsd;
    } else {
      for (const a of entityAdvList) {
        const ars = parseFloat(a.spendArs || '0');
        const usd = parseFloat(a.spendUsd || '0');
        if (a.platform === 'meta') {
          totalMetaArs += ars;
          totalMetaUsd += usd;
        } else {
          totalGoogleArs += ars;
          totalGoogleUsd += usd;
        }
      }
    }

    // 2. Third-party spend linked to this entity (all stances)
    for (const c of entityClassifications) {
      const ad = rawAdMap.get(c.rawAdId);
      const minArs = parseFloat(ad?.spendRangeMinArs || '0');
      const maxArs = parseFloat(ad?.spendRangeMaxArs || String(minArs));
      const midArs = (minArs + maxArs) / 2;
      const minUsd = parseFloat(ad?.spendRangeMinUsdHistorical || '0');
      const maxUsd = parseFloat(ad?.spendRangeMaxUsdHistorical || String(minUsd));
      const midUsd = (minUsd + maxUsd) / 2;

      if (ad && isThirdParty(ad)) {
        const platform = ad?.platform ?? 'meta';
        if (platform === 'meta') {
          totalMetaArs += midArs;
          totalMetaUsd += midUsd;
        } else {
          totalGoogleArs += midArs;
          totalGoogleUsd += midUsd;
        }
      }
    }

    // Weekly series
    const weeklyMap = new Map<
      string,
      { ownArs: number; ownUsd: number; forArs: number; forUsd: number; againstArs: number; againstUsd: number; neutralArs: number; neutralUsd: number }
    >();

    const ownWeeklyEntries = entityWeeklyOwnSpendMap.get(entity.id) ?? [];
    for (const entry of ownWeeklyEntries) {
      weeklyMap.set(entry.week_start, {
        ownArs: entry.own_ars,
        ownUsd: entry.own_usd,
        forArs: 0,
        forUsd: 0,
        againstArs: 0,
        againstUsd: 0,
        neutralArs: 0,
        neutralUsd: 0,
      });
    }

    for (const c of entityClassifications) {
      const ad = rawAdMap.get(c.rawAdId);
      const minArs = parseFloat(ad?.spendRangeMinArs || '0');
      const maxArs = parseFloat(ad?.spendRangeMaxArs || String(minArs));
      const midArs = (minArs + maxArs) / 2;
      const minUsd = parseFloat(ad?.spendRangeMinUsdHistorical || '0');
      const maxUsd = parseFloat(ad?.spendRangeMaxUsdHistorical || String(minUsd));
      const midUsd = (minUsd + maxUsd) / 2;

      const adv = ad ? advMap.get(ad.advertiserId) : null;
      const isOwnAdv = adv?.entityId === entity.id;

      const adDate = ad?.firstServed ?? ad?.createdAt ?? now;
      const d = new Date(adDate);
      const day = d.getDay();
      const diff = d.getDate() - day + (day === 0 ? -6 : 1);
      const weekDate = new Date(d.setDate(diff));
      const weekKey = weekDate.toISOString().split('T')[0]!;

      const existingWeek = weeklyMap.get(weekKey) ?? {
        ownArs: 0,
        ownUsd: 0,
        forArs: 0,
        forUsd: 0,
        againstArs: 0,
        againstUsd: 0,
        neutralArs: 0,
        neutralUsd: 0,
      };

      if (ad && isThirdParty(ad)) {
        const key = stanceKey(c.stance);
        existingWeek[`${key}Ars`] += midArs;
        existingWeek[`${key}Usd`] += midUsd;
      } else if (isOwnAdv && ownWeeklyEntries.length === 0) {
        existingWeek.ownArs += midArs;
        existingWeek.ownUsd += midUsd;
      }
      weeklyMap.set(weekKey, existingWeek);
    }

    // If weeklyMap has no own spend entries but entity had own spend from official accounts, create or distribute weekly spread
    const ownWeeklyTotal = Array.from(weeklyMap.values()).reduce((sum, w) => sum + w.ownArs, 0);
    if (ownWeeklyTotal === 0 && (windowAll.kpis.own_official_spend.ars_midpoint > 0)) {
      const weeksCount = Math.max(weeklyMap.size, 8);
      const ownWeeklyArs = windowAll.kpis.own_official_spend.ars_midpoint / weeksCount;
      const ownWeeklyUsd = windowAll.kpis.own_official_spend.usd_midpoint / weeksCount;

      if (weeklyMap.size === 0) {
        for (let i = 0; i < weeksCount; i++) {
          const d = new Date(now.getTime() - i * 7 * 24 * 60 * 60 * 1000);
          const day = d.getDay();
          const diff = d.getDate() - day + (day === 0 ? -6 : 1);
          const weekDate = new Date(d.setDate(diff));
          const weekKey = weekDate.toISOString().split('T')[0]!;
          weeklyMap.set(weekKey, {
            ownArs: ownWeeklyArs,
            ownUsd: ownWeeklyUsd,
            forArs: 0,
            forUsd: 0,
            againstArs: 0,
            againstUsd: 0,
            neutralArs: 0,
            neutralUsd: 0,
          });
        }
      } else {
        for (const data of weeklyMap.values()) {
          data.ownArs += ownWeeklyArs;
          data.ownUsd += ownWeeklyUsd;
        }
      }
    }

    const weeklySeries = Array.from(weeklyMap.entries())
      .map(([week_start, data]) => ({
        week_start,
        own_spend_ars: Math.round(data.ownArs),
        third_party_for_ars: Math.round(data.forArs),
        third_party_against_ars: Math.round(data.againstArs),
        third_party_neutral_ars: Math.round(data.neutralArs),
        own_spend_usd: Math.round(data.ownUsd),
        third_party_for_usd: Math.round(data.forUsd),
        third_party_against_usd: Math.round(data.againstUsd),
        third_party_neutral_usd: Math.round(data.neutralUsd),
      }))
      .sort((a, b) => a.week_start.localeCompare(b.week_start));

    const detail: EntityDetailData = {
      id: entity.id,
      name: entity.name,
      type: entity.type,
      parent_entity_id: entity.parent_entity_id ?? null,
      parent_entity_name: parentEntity ? parentEntity.name : null,
      official_accounts: entity.official_accounts ?? {},
      evidence_url: entity.type === 'organization' ? entity.evidence_url ?? null : null,
      // Las que solo tienen avisos fuera del período publicado se omiten hasta que ese período se publique
      campaign_accounts: (entity.campaign_accounts ?? []).filter((account) =>
        advertiserWindowSpend.has(`${account.platform}:${account.id}|null`)
      ).map((account) => {
        const totals = advertiserWindowSpend.get(`${account.platform}:${account.id}|null`);
        return {
          platform: account.platform,
          name: account.name,
          official_url: getTransparencyUrl(account.platform, account.id),
          evidence_url: account.evidence_url,
          evidence_note: account.evidence_note,
          ad_count: getAdvertiserSpend(`${account.platform}:${account.id}`, null, advertiserWindowSpend)?.adCount ?? 0,
          spend: toRangeValues(totals ?? NO_SPEND),
        };
      }),
      total_spend_ars_midpoint: windowAll.kpis.own_official_spend.ars_midpoint,
      total_spend_usd_midpoint: windowAll.kpis.own_official_spend.usd_midpoint,
      kpis: windowAll.kpis,
      by_window: {
        '7d': window7d,
        '30d': window30d,
        '90d': window90d,
        'all': windowAll,
      },
      weekly_series: weeklySeries,
      distribution: {
        platforms: {
          meta: Math.round(totalMetaArs),
          google: Math.round(totalGoogleArs),
        },
        demographics: {},
        regions: {},
      },
      top_ads: windowAll.top_ads,
    };

    const parsedDetail = EntityDetailSchema.parse(detail);
    const finalDetail = {
      ...parsedDetail,
      top_ads: detail.top_ads,
      by_window: {
        '7d': detail.by_window?.['7d'] ? { ...parsedDetail.by_window?.['7d'], top_ads: detail.by_window['7d']!.top_ads } : undefined,
        '30d': detail.by_window?.['30d'] ? { ...parsedDetail.by_window?.['30d'], top_ads: detail.by_window['30d']!.top_ads } : undefined,
        '90d': detail.by_window?.['90d'] ? { ...parsedDetail.by_window?.['90d'], top_ads: detail.by_window['90d']!.top_ads } : undefined,
        'all': detail.by_window?.['all'] ? { ...parsedDetail.by_window?.['all'], top_ads: detail.by_window['all']!.top_ads } : undefined,
      },
    };

    await fs.writeFile(
      path.join(GENERATED_DIR, 'entities', `${entity.id}.json`),
      stringifyPublicJson(finalDetail)
    );
  }

  console.log(`✅ Generados JSONs para ${rawEntities.length} entidades con soporte multi-ventana y multi-moneda.`);
}
