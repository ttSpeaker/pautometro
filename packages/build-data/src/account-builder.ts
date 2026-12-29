import {
  ACCOUNT_STANCES,
  AccountDetailSchema,
  isPlatformBoilerplateText,
  type AccountDetail,
  type AccountKind,
  type AccountStance,
} from '@gastos/shared';
import { getAdSnapshotUrl, getTransparencyUrl, toRangeValues, type NeutralFocus, type SpendTotals } from './json-builder.js';

/** Gasto desde el que una cuenta tiene ficha propia: cubre el 99% del total. */
export const ACCOUNT_PAGE_MIN_USD = 500;
/** Avisos que se listan en cada ficha, de mayor a menor gasto. */
export const ACCOUNT_TOP_ADS = 10;

export interface AccountMonthRow extends SpendTotals {
  advertiser_id: string;
  month: string;
  ad_count: number;
  first_ad: string | null;
  last_ad: string | null;
}

export interface AccountFunderRow extends SpendTotals {
  advertiser_id: string;
  name: string | null;
  ad_count: number;
}

export interface AccountAdRow extends SpendTotals {
  advertiser_id: string;
  id: string;
  platform_ad_id: string;
  ad_url: string | null;
  text: string | null;
  date: string | null;
  /** Avisos de la cuenta con este mismo texto; el gasto es la suma de todos. */
  ad_count: number;
}

/** Aviso analizado. entity_id null: no nombra a un actor del catálogo. */
export interface AccountReading extends SpendTotals {
  ad_id: string;
  advertiser_id: string;
  entity_id: string | null;
  stance: string | null;
  focus: NeutralFocus | null;
  quote: string | null;
  model_version: string | null;
}

export interface AccountInput {
  id: string;
  platform: 'google' | 'meta';
  platformId: string;
  name: string;
  entityId: string | null;
  verified: boolean;
  kind?: { kind: AccountKind; quote: string | null } | undefined;
  shown?: AccountDetail['shown'] | undefined;
}

type Counted = SpendTotals & { ad_count: number };
const empty = (): Counted => ({ ars_min: 0, ars_max: 0, usd_min: 0, usd_max: 0, ad_count: 0 });
function add(target: Counted, row: SpendTotals, count: number): void {
  target.ars_min += row.ars_min;
  target.ars_max += row.ars_max;
  target.usd_min += row.usd_min;
  target.usd_max += row.usd_max;
  target.ad_count += count;
}
const finish = (t: Counted) => ({ ...toRangeValues(t), ad_count: t.ad_count });

function groupBy<T extends { advertiser_id: string }>(rows: T[]): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const list = map.get(row.advertiser_id);
    if (list) list.push(row);
    else map.set(row.advertiser_id, [row]);
  }
  return map;
}

export function readingStance(stance: string | null, focus: NeutralFocus | null): AccountStance {
  return stance === 'for' || stance === 'against' ? stance : focus ?? 'unread';
}

/** Arma las fichas de las cuentas que superan el gasto mínimo, de mayor a menor. */
export function buildAccounts(input: {
  accounts: AccountInput[];
  entityNames: Map<string, string>;
  months: AccountMonthRow[];
  funders: AccountFunderRow[];
  ads: AccountAdRow[];
  readings: AccountReading[];
}): AccountDetail[] {
  const months = groupBy(input.months);
  const funders = groupBy(input.funders);
  const ads = groupBy(input.ads);
  const readings = groupBy(input.readings);
  const nameOf = (id: string) => input.entityNames.get(id) ?? id;

  const result: AccountDetail[] = [];
  for (const account of input.accounts) {
    const monthRows = [...(months.get(account.id) ?? [])].sort((a, b) => a.month.localeCompare(b.month));
    const total = empty();
    for (const row of monthRows) add(total, row, row.ad_count);
    if ((total.usd_min + total.usd_max) / 2 < ACCOUNT_PAGE_MIN_USD) continue;

    const analysed = empty();
    const byAd = new Map<string, AccountReading>();
    const actors = new Map<string, { total: Counted; stances: Map<AccountStance, Counted> }>();
    for (const r of readings.get(account.id) ?? []) {
      add(analysed, r, 1);
      if (!r.entity_id) continue;
      byAd.set(r.ad_id, r);
      const actor = actors.get(r.entity_id) ?? { total: empty(), stances: new Map<AccountStance, Counted>() };
      const key = readingStance(r.stance, r.focus);
      const bucket = actor.stances.get(key) ?? empty();
      add(actor.total, r, 1);
      add(bucket, r, 1);
      actor.stances.set(key, bucket);
      actors.set(r.entity_id, actor);
    }

    result.push(
      AccountDetailSchema.parse({
        id: account.id,
        platform: account.platform,
        platform_id: account.platformId,
        name: account.name.trim(),
        official_url: getTransparencyUrl(account.platform, account.platformId),
        entity:
          account.verified && account.entityId
            ? { id: account.entityId, name: nameOf(account.entityId) }
            : null,
        kind: account.verified ? null : (account.kind ?? null),
        shown: account.shown ?? null,
        spend: toRangeValues(total),
        ad_count: total.ad_count,
        first_ad: monthRows.map((m) => m.first_ad).filter(Boolean).sort()[0] ?? null,
        last_ad: monthRows.map((m) => m.last_ad).filter(Boolean).sort().at(-1) ?? null,
        funders: (funders.get(account.id) ?? [])
          .map((f) => ({ name: f.name, ...toRangeValues(f), ad_count: f.ad_count }))
          .sort((a, b) => b.usd_midpoint - a.usd_midpoint),
        months: monthRows.map((m) => ({ month: m.month, ...toRangeValues(m), ad_count: m.ad_count })),
        analysed: finish(analysed),
        actors: Array.from(actors, ([entity_id, a]) => ({
          entity_id,
          name: nameOf(entity_id),
          ...finish(a.total),
          stances: ACCOUNT_STANCES.flatMap((stance) => {
            const bucket = a.stances.get(stance);
            return bucket ? [{ stance, ...finish(bucket) }] : [];
          }),
        })).sort((a, b) => b.usd_midpoint - a.usd_midpoint),
        top_ads: (ads.get(account.id) ?? [])
          .sort((a, b) => b.usd_min + b.usd_max - a.usd_min - a.usd_max || a.id.localeCompare(b.id))
          .map((ad) => {
            const r = byAd.get(ad.id);
            return {
              id: ad.id,
              url: getAdSnapshotUrl(account.platform, ad.platform_ad_id, ad.ad_url),
              // Un aviso retirado por Meta muestra una leyenda en lugar de su texto
              text: ad.text && !isPlatformBoilerplateText(ad.text) ? ad.text.trim() : null,
              date: ad.date,
              ad_count: ad.ad_count,
              spend: toRangeValues(ad),
              reading: r?.entity_id
                ? {
                    entity_id: r.entity_id,
                    entity_name: nameOf(r.entity_id),
                    stance: readingStance(r.stance, r.focus),
                    quote: r.quote,
                    model_version: r.model_version,
                  }
                : null,
            };
          }),
      })
    );
  }
  return result.sort((a, b) => b.spend.usd_midpoint - a.spend.usd_midpoint);
}

/** Frena la publicación si lo que suman las partes de una ficha supera a su total. */
export function findAccountProblems(accounts: AccountDetail[]): string[] {
  const over = accounts.filter((a) => {
    // Redondeo de cada fila sumada
    const limit = a.spend.usd_midpoint + a.funders.length + a.actors.length + 1;
    return (
      a.analysed.usd_midpoint > limit ||
      a.funders.reduce((s, f) => s + f.usd_midpoint, 0) > limit ||
      a.actors.reduce((s, x) => s + x.usd_midpoint, 0) > limit
    );
  });
  return over.map((a) => `cuenta ${a.id}: el desglose supera a su gasto total`);
}
