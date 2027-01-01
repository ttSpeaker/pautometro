import { describe, expect, it } from 'vitest';
import { buildWeekly, completeWeeks, isPublicBody, weekFractions, weeksBetween, type IssueReading, type WeeklyAdRow } from './weekly-builder.js';

const spend = (usd: number) => ({ ars_min: usd * 1000, ars_max: usd * 1000, usd_min: usd, usd_max: usd });
const weeks = ['2026-12-07', '2026-12-14', '2026-12-21'];
const ad = (id: string, account: string, day: string, usd: number, lastDay = day): WeeklyAdRow => ({
  reading_id: id, advertiser_id: account, advertiser_name: ` Cuenta ${account} `, public_body: account === 'gob', ad_url: `https://x/${id}`,
  first_day: day, last_day: lastDay, ...spend(usd),
});
const build = (ads: WeeklyAdRow[], readings: Record<string, IssueReading>) =>
  buildWeekly({
    updatedAt: '2026-12-28T00:00:00Z', weeks, ads, readings, models: ['m1', 'm2'],
    groups: weeks.flatMap((week) => [
      { week, group: 'politics' as const, ad_count: 1, ...spend(1000) },
      { week, group: 'unlinked' as const, ad_count: 3, ...spend(3000) },
    ]),
    kinds: [
      { week: weeks[0]!, kind: 'survey' as const, ...spend(1000) },
      { week: weeks[0]!, kind: 'unreviewed' as const, ...spend(2000) },
    ],
  });

describe('completeWeeks', () => {
  it('leaves out the current week, also on Mondays and Sundays', () => {
    expect(completeWeeks('2026-12-28', 2)).toEqual(['2026-12-14', '2026-12-21']);
    expect(completeWeeks('2026-12-27', 2)).toEqual(['2026-12-07', '2026-12-14']);
  });
});

describe('weeksBetween', () => {
  it('covers the period and stops at the last finished week', () => {
    expect(weeksBetween('2025-10-13', '2025-10-26', '2026-12-28')).toEqual(['2025-10-13', '2025-10-20']);
    expect(weeksBetween('2026-12-14', '2027-10-24', '2026-12-28')).toEqual(['2026-12-14', '2026-12-21']);
  });
});

describe('weekFractions', () => {
  it('splits an ad evenly between its active days', () => {
    expect(weekFractions('2026-12-12', '2026-12-15', weeks)).toEqual([0.5, 0.5, 0]);
    expect(weekFractions('2026-12-01', '2026-12-10', weeks)).toEqual([0.4, 0, 0]);
    expect(weekFractions('2026-12-22', '2026-12-20', weeks)).toEqual([0, 0, 1]);
  });
});

describe('buildWeekly', () => {
  const issue = (name: string): IssueReading => ({ issue: name, quote: `cita de ${name}` });

  it('adds up the groups and reports how much was read and has an issue', () => {
    const { weeks: [first] } = build([ad('a', '1', '2026-12-08', 600), ad('b', '2', '2026-12-08', 1400)], {
      a: issue('veto'), b: { issue: null, quote: null },
    });
    expect(first).toMatchObject({ ad_count: 4, read_share: 0.5, issue_share: 0.3, issue_count: 1 });
    expect(first?.spend.usd_midpoint).toBe(4000);
    expect(first?.groups.map((g) => g.group)).toEqual(['unlinked', 'politics']);
    expect(first?.unlinked_kinds.map((k) => [k.kind, k.spend.usd_midpoint])).toEqual([['unreviewed', 2000], ['survey', 1000]]);
    expect(first?.top[0]).toMatchObject({
      name: 'Veto', account_count: 1,
      examples: [{ account: 'Cuenta 1', evidence_quote: 'cita de veto', url: 'https://x/a' }],
    });
  });

  it('marks as growing only issues pushed by several accounts, without a dominant one', () => {
    const base = ad('base', '9', '2026-12-08', 1000);
    const many = ['1', '2', '3', '4', '5'].map((n) => ad(`n${n}`, n, '2026-12-15', 100));
    const readings = { base: { issue: null, quote: null }, ...Object.fromEntries(many.map((a) => [a.reading_id, issue('paro')])) };
    const grown = build([base, ...many], readings).weeks[1];
    expect(grown?.growing.map((i) => [i.name, i.account_count])).toEqual([['Paro', 5]]);
    expect(grown?.top).toEqual([]);
    expect(grown?.growing[0]?.history.map((h) => h.usd_midpoint)).toEqual([0, 500]);

    const dominated = many.map((a, i) => (i === 0 ? { ...a, ...spend(5000) } : a));
    expect(build([base, ...dominated], readings).weeks[1]?.growing).toEqual([]);
    expect(build(many, readings).weeks[1]?.growing).toEqual([]);
  });

  it('lists apart the issues paid mostly by public bodies', () => {
    const [first] = build([ad('a', 'gob', '2026-12-08', 60), ad('b', '2', '2026-12-08', 40), ad('c', '3', '2026-12-08', 10)], {
      a: issue('obra'), b: issue('obra'), c: issue('paro'),
    }).weeks;
    expect(first?.top_public.map((i) => i.name)).toEqual(['Obra']);
    expect(first?.top.map((i) => i.name)).toEqual(['Paro']);
    expect(isPublicBody('Municipalidad de X', null)).toBe(true);
    expect(isPublicBody('Gobierno Abierto Ya', 'party')).toBe(false);
    expect(isPublicBody('Noticias de la Municipalidad', undefined)).toBe(false);
  });

  it('keeps totals for weeks whose ads were not read', () => {
    expect(build([], {}).weeks[2]).toMatchObject({ read_share: 0, issue_share: 0, growing: [], top: [] });
  });
});
