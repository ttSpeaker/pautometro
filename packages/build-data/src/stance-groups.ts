import type { StanceGroup, StanceGroupAccount } from '@gastos/shared';
import { toRangeValues, type SpendTotals } from './json-builder.js';

export interface StanceGroupEntity {
  name: string;
  parent_entity_id?: string | null | undefined;
  governs_entity_id?: string | undefined;
}

export interface StanceGroupAd extends SpendTotals {
  ad_id: string;
  url: string;
  entity_id: string;
  stance: string | null;
  quote: string | null;
  model_version: string | null;
  account: { id: string; name: string; entity_id: string | null; is_official: boolean };
}

type Sum = SpendTotals & { ad_count: number };
const newSum = (): Sum => ({ ars_min: 0, ars_max: 0, usd_min: 0, usd_max: 0, ad_count: 0 });
const addTo = (sum: Sum, ad: SpendTotals) => {
  sum.ars_min += ad.ars_min;
  sum.ars_max += ad.ars_max;
  sum.usd_min += ad.usd_min;
  sum.usd_max += ad.usd_max;
  sum.ad_count += 1;
};
const finish = (sum: Sum) => ({ ...toRangeValues(sum), ad_count: sum.ad_count });
const midpoint = (ad: SpendTotals) => (ad.usd_min + ad.usd_max) / 2;

/** Espacio de cada actor: sube por `parent_entity_id`; un gobierno va con quien lo encabeza. */
export function spaceResolver(entities: ReadonlyMap<string, StanceGroupEntity>): (id: string) => string {
  const governorOf = new Map<string, string>();
  for (const [id, e] of entities) if (e.governs_entity_id) governorOf.set(e.governs_entity_id, id);
  return (id) => {
    const seen = new Set<string>();
    let current = id;
    while (!seen.has(current)) {
      seen.add(current);
      current = governorOf.get(current) ?? entities.get(current)?.parent_entity_id ?? current;
    }
    return current;
  };
}

/**
 * Cuentas fuera del catálogo según la postura de sus avisos sobre cada espacio.
 * Cada monto suma solo los avisos con esa postura, no todo el gasto de la cuenta.
 */
export function buildStanceGroups(
  ads: StanceGroupAd[],
  entities: ReadonlyMap<string, StanceGroupEntity>
): StanceGroup[] {
  const spaceOf = spaceResolver(entities);
  type Account = { id: string; name: string; sum: Sum; example: StanceGroupAd | null };
  type Side = { sum: Sum; accounts: Map<string, Account> };
  const newSide = (): Side => ({ sum: newSum(), accounts: new Map() });
  const spaces = new Map<string, { for: Side; against: Side; neutral: Side; members: Map<string, number> }>();
  const seen = new Set<string>();

  for (const ad of ads) {
    if (ad.account.entity_id || ad.account.is_official) continue;
    const id = spaceOf(ad.entity_id);
    if (seen.has(`${id}|${ad.ad_id}`)) continue;
    seen.add(`${id}|${ad.ad_id}`);

    const space = spaces.get(id) ?? { for: newSide(), against: newSide(), neutral: newSide(), members: new Map() };
    spaces.set(id, space);
    const stance = ad.stance === 'for' || ad.stance === 'against' ? ad.stance : 'neutral';
    if (stance !== 'neutral') space.members.set(ad.entity_id, (space.members.get(ad.entity_id) ?? 0) + 1);

    const side = space[stance];
    addTo(side.sum, ad);
    const account = side.accounts.get(ad.account.id) ?? { ...ad.account, sum: newSum(), example: null };
    side.accounts.set(ad.account.id, account);
    addTo(account.sum, ad);
    if (ad.quote && (!account.example || midpoint(ad) > midpoint(account.example))) account.example = ad;
  }

  const listAccounts = (side: Side): StanceGroupAccount[] =>
    Array.from(side.accounts.values(), ({ id, name, sum, example }) => ({
      id,
      name,
      spend: finish(sum),
      example: example?.quote
        ? { url: example.url, quote: example.quote, model_version: example.model_version }
        : null,
    })).sort((a, b) => b.spend.usd_midpoint - a.spend.usd_midpoint || a.id.localeCompare(b.id));

  return Array.from(spaces, ([id, space]) => ({
    id,
    name: entities.get(id)?.name ?? id,
    members: Array.from(space.members, ([entity_id, ad_count]) => ({
      entity_id,
      name: entities.get(entity_id)?.name ?? entity_id,
      ad_count,
    })).sort((a, b) => b.ad_count - a.ad_count || a.entity_id.localeCompare(b.entity_id)),
    for: { ...finish(space.for.sum), accounts: listAccounts(space.for) },
    against: { ...finish(space.against.sum), accounts: listAccounts(space.against) },
    neutral: { ...finish(space.neutral.sum), account_count: space.neutral.accounts.size },
  }))
    .filter((g) => g.for.accounts.length + g.against.accounts.length >= 2)
    .sort(
      (a, b) =>
        b.for.usd_midpoint + b.against.usd_midpoint - a.for.usd_midpoint - a.against.usd_midpoint ||
        a.id.localeCompare(b.id)
    );
}
