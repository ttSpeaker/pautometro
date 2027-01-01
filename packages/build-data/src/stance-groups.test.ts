import { describe, expect, it } from 'vitest';
import { buildStanceGroups, spaceResolver, type StanceGroupAd } from './stance-groups.js';

const entities = new Map([
  ['lla', { name: 'LLA' }],
  ['milei', { name: 'Milei', parent_entity_id: 'lla', governs_entity_id: 'nacion' }],
  ['karina', { name: 'Karina', parent_entity_id: 'lla' }],
  ['nacion', { name: 'Nación' }],
  ['fit', { name: 'FIT' }],
  ['pts', { name: 'PTS', parent_entity_id: 'fit' }],
  ['bregman', { name: 'Bregman', parent_entity_id: 'pts' }],
]);

let next = 0;
const ad = (account: string, entity_id: string, stance: string, usd: number, extra: Partial<StanceGroupAd> = {}): StanceGroupAd => ({
  ad_id: `ad${next++}`,
  url: `https://example.org/${account}/${usd}`,
  entity_id,
  stance,
  quote: `cita ${usd}`,
  model_version: 'm',
  account: { id: account, name: account, entity_id: null, is_official: false },
  ars_min: 0,
  ars_max: 0,
  usd_min: usd,
  usd_max: usd * 3,
  ...extra,
});

describe('spaceResolver', () => {
  it('climbs to the top of the space and takes a government to who heads it', () => {
    const spaceOf = spaceResolver(entities);
    expect(['bregman', 'nacion', 'karina', 'lla', 'unknown'].map(spaceOf)).toEqual(['fit', 'lla', 'lla', 'lla', 'unknown']);
  });
});

describe('buildStanceGroups', () => {
  it('joins the actors of a space and keeps each stance apart', () => {
    const [group, ...rest] = buildStanceGroups(
      [
        ad('a', 'milei', 'for', 10),
        ad('a', 'karina', 'for', 20),
        ad('a', 'nacion', 'against', 1),
        ad('b', 'lla', 'against', 5),
        ad('c', 'milei', 'neutral', 100),
      ],
      entities
    );
    expect(rest).toEqual([]);
    expect(group!.id).toBe('lla');
    expect(group!.for).toMatchObject({ usd_min: 30, usd_max: 90, usd_midpoint: 60, ad_count: 2 });
    expect(group!.for.accounts).toHaveLength(1);
    expect(group!.for.accounts[0]!.example).toEqual({ url: 'https://example.org/a/20', quote: 'cita 20', model_version: 'm' });
    expect(group!.against.accounts.map((a) => a.id)).toEqual(['b', 'a']);
    expect(group!.neutral).toMatchObject({ usd_midpoint: 200, ad_count: 1, account_count: 1 });
  });

  it('leaves out accounts of the catalogue and counts an ad once per space', () => {
    const twice = ad('a', 'milei', 'for', 10);
    const official = { id: 'o', name: 'o', entity_id: 'lla', is_official: true };
    const [group] = buildStanceGroups(
      [twice, { ...twice, entity_id: 'lla' }, ad('b', 'lla', 'for', 1), ad('o', 'lla', 'for', 50, { account: official })],
      entities
    );
    expect(group!.for.ad_count).toBe(2);
    expect(group!.for.accounts.map((a) => a.id)).toEqual(['a', 'b']);
  });

  it('needs at least two accounts with a stance', () => {
    expect(buildStanceGroups([ad('a', 'pts', 'for', 10), ad('b', 'pts', 'neutral', 10)], entities)).toEqual([]);
  });
});
