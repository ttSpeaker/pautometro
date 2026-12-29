import { describe, expect, it } from 'vitest';
import { buildAccounts, findAccountProblems, type AccountReading } from './account-builder.js';

const spend = (usd: number) => ({ ars_min: usd * 1000, ars_max: usd * 1200, usd_min: usd, usd_max: usd });
const account = { id: 'meta:1', platform: 'meta' as const, platformId: '1', name: ' Página ', entityId: null, verified: false };
const month = (advertiser_id: string, m: string, usd: number) => ({
  advertiser_id, month: m, ad_count: 2, first_ad: `${m}-03`, last_ad: `${m}-20`, ...spend(usd),
});
const reading = (ad_id: string, usd: number, extra: Partial<AccountReading>): AccountReading => ({
  ad_id, advertiser_id: 'meta:1', entity_id: 'x', stance: 'neutral', focus: null, quote: 'cita', model_version: 'm', ...spend(usd), ...extra,
});
const ad = (id: string, usd: number, text: string | null) => ({
  advertiser_id: 'meta:1', id, platform_ad_id: id, ad_url: null, text, date: '2026-02-03', ad_count: 1, ...spend(usd),
});

const build = (readings: AccountReading[] = []) =>
  buildAccounts({
    accounts: [account, { ...account, id: 'meta:2', platformId: '2' }],
    entityNames: new Map([['x', 'Actor X']]),
    months: [month('meta:1', '2026-03', 400), month('meta:1', '2026-02', 300), month('meta:2', '2026-02', 499)],
    funders: [{ advertiser_id: 'meta:1', name: null, ad_count: 4, ...spend(700) }],
    ads: [ad('a', 10, 'Este anuncio se publicó sin un descargo de responsabilidad.'), ad('b', 90, 'Texto')],
    readings,
  });

describe('buildAccounts', () => {
  it('only creates pages above the minimum and orders months and ads', () => {
    const [detail, ...rest] = build();
    expect(rest).toEqual([]);
    expect(detail).toMatchObject({ name: 'Página', entity: null, ad_count: 4, first_ad: '2026-02-03', last_ad: '2026-03-20' });
    expect(detail?.spend.usd_midpoint).toBe(700);
    expect(detail?.months.map((m) => m.month)).toEqual(['2026-02', '2026-03']);
    expect(detail?.top_ads.map((a) => [a.id, a.text])).toEqual([['b', 'Texto'], ['a', null]]);
  });

  it('shows the reviewed kind only while the account is outside the catalogue', () => {
    const kind = { kind: 'media' as const, quote: 'Últimas noticias' };
    const run = (extra: object) =>
      buildAccounts({
        accounts: [{ ...account, kind, ...extra }], entityNames: new Map([['x', 'Actor X']]),
        months: [month('meta:1', '2026-03', 700)], funders: [], ads: [], readings: [],
      })[0]?.kind;
    expect(run({})).toEqual(kind);
    expect(run({ verified: true, entityId: 'x' })).toBeNull();
    expect(run({ kind: undefined })).toBeNull();
  });

  it('carries what the Google library showed, also for accounts in the catalogue', () => {
    const shown = {
      summary: 'A favor del Actor X.', reviewed_at: '2026-12-28', model_version: 'm',
      ads: [{ url: 'https://adstransparency.google.com/a', state: 'removed' as const, text: null }],
    };
    const run = (extra: object) =>
      buildAccounts({
        accounts: [{ ...account, ...extra }], entityNames: new Map([['x', 'Actor X']]),
        months: [month('meta:1', '2026-03', 700)], funders: [], ads: [], readings: [],
      })[0]?.shown;
    expect(run({ shown, verified: true, entityId: 'x' })).toEqual(shown);
    expect(run({})).toBeNull();
  });

  it('splits the spend about an actor by stance and keeps ads without actor only in the analysed total', () => {
    const [detail] = build([
      reading('b', 90, { stance: 'against', focus: 'favourable' }),
      reading('c', 50, { focus: 'unfavourable' }),
      reading('d', 20, {}),
      reading('a', 10, { entity_id: null, stance: null }),
    ]);
    expect(detail?.analysed).toMatchObject({ usd_midpoint: 170, ad_count: 4 });
    expect(detail?.actors).toHaveLength(1);
    expect(detail?.actors[0]).toMatchObject({ name: 'Actor X', usd_midpoint: 160, ad_count: 3 });
    expect(detail?.actors[0]?.stances.map((s) => [s.stance, s.usd_midpoint])).toEqual([
      ['against', 90], ['unfavourable', 50], ['unread', 20],
    ]);
    expect(detail?.top_ads.map((a) => a.reading?.stance ?? null)).toEqual(['against', null]);
  });

  it('reports a breakdown larger than the total', () => {
    expect(findAccountProblems(build())).toEqual([]);
    expect(findAccountProblems(build([reading('b', 900, {})]))).toHaveLength(1);
  });
});
