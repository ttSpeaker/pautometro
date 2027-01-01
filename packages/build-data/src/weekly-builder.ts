import type { OutsideKind, SpendRangeValues, WeeklyData, WeeklyGroup, WeeklyIssue } from '@gastos/shared';

/** Semanas completas, de lunes a domingo, que muestra el sitio. */
export const WEEKS_SHOWN = 12;
/** Un asunto crece si lo mencionan varias cuentas, ninguna concentra el gasto y su parte del total se duplica. */
const GROWTH = { minAccounts: 5, maxAccountShare: 0.6, factor: 2, minUsd: 300 };
const TOP_ISSUES = 8;
/** Municipios y otros organismos que todavía no están en el catálogo pero lo dicen en su nombre. */
const PUBLIC_BODY_NAME = /^\s*(municipalidad|municipio|gobierno|gob\.|ministerio|secretar[ií]a|intendencia|comuna)\b/i;
const MAX_ACCOUNTS = 5;
const MAX_EXAMPLES = 3;
const DAY = 86_400_000;

export function isPublicBody(name: string, entityType: string | null | undefined): boolean {
  return entityType ? entityType === 'state_org' : PUBLIC_BODY_NAME.test(name);
}

export interface Spend {
  ars_min: number;
  ars_max: number;
  usd_min: number;
  usd_max: number;
}

/** Gasto de una semana ya repartido entre los días activos de cada aviso. */
export interface WeeklyGroupRow extends Spend {
  week: string;
  group: WeeklyGroup;
  ad_count: number;
}

/** Lo mismo para las cuentas fuera del catálogo, según cómo se presentan. */
export interface WeeklyKindRow extends Spend {
  week: string;
  kind: OutsideKind;
}

/** Copias de un mismo texto en una cuenta, con las mismas fechas. `reading_id` es el aviso que se leyó. */
export interface WeeklyAdRow extends Spend {
  reading_id: string;
  advertiser_id: string;
  advertiser_name: string;
  public_body: boolean;
  ad_url: string;
  first_day: string;
  last_day: string;
}

/** Lectura de un aviso, en data/asuntos.json. `issue` es null si el aviso no trata un asunto concreto. */
export interface IssueReading {
  issue: string | null;
  quote: string | null;
}

const time = (day: string) => Date.parse(`${day}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const mid = (s: Spend) => (s.usd_min + s.usd_max) / 2;
const zero = (): Spend => ({ ars_min: 0, ars_max: 0, usd_min: 0, usd_max: 0 });

function add(target: Spend, s: Spend, factor = 1) {
  target.ars_min += s.ars_min * factor;
  target.ars_max += s.ars_max * factor;
  target.usd_min += s.usd_min * factor;
  target.usd_max += s.usd_max * factor;
}

function range(s: Spend): SpendRangeValues {
  return {
    ars_min: Math.round(s.ars_min),
    ars_max: Math.round(s.ars_max),
    ars_midpoint: Math.round((s.ars_min + s.ars_max) / 2),
    usd_min: Math.round(s.usd_min),
    usd_max: Math.round(s.usd_max),
    usd_midpoint: Math.round(mid(s)),
  };
}

/** Lunes de las últimas semanas completas antes de `today`, de la más vieja a la más nueva. */
export function completeWeeks(today: string, count = WEEKS_SHOWN): string[] {
  const t = time(today);
  const monday = t - ((new Date(t).getUTCDay() + 6) % 7) * DAY;
  return Array.from({ length: count }, (_, i) => iso(monday - (count - i) * 7 * DAY));
}

/** Lunes de las semanas de un período con fechas fijas, solo las ya terminadas. */
export function weeksBetween(start: string, end: string, today: string): string[] {
  const weeks: string[] = [];
  for (let t = time(start); t <= time(end) && t + 7 * DAY <= time(today); t += 7 * DAY) weeks.push(iso(t));
  return weeks;
}

/** Parte del aviso que cae en cada semana, repartiendo el gasto en partes iguales entre sus días activos. */
export function weekFractions(firstDay: string, lastDay: string, weeks: string[]): number[] {
  const from = time(firstDay);
  const to = Math.max(from, time(lastDay));
  const days = (to - from) / DAY + 1;
  return weeks.map((week) => {
    const start = time(week);
    const overlap = (Math.min(to, start + 6 * DAY) - Math.max(from, start)) / DAY + 1;
    return Math.max(0, overlap) / days;
  });
}

interface IssueWeek {
  total: Spend;
  publicUsd: number;
  accounts: Map<string, { name: string; spend: Spend }>;
  ads: Array<{ row: WeeklyAdRow; usd: number }>;
}

export function buildWeekly(input: {
  updatedAt: string;
  weeks: string[];
  groups: WeeklyGroupRow[];
  kinds: WeeklyKindRow[];
  ads: WeeklyAdRow[];
  readings: Record<string, IssueReading>;
  models: string[];
  milestones?: WeeklyData['milestones'];
}): WeeklyData {
  const { weeks, readings } = input;
  const readTotals = weeks.map(() => 0);
  const issues = new Map<string, IssueWeek[]>();

  for (const row of input.ads) {
    const reading = readings[row.reading_id];
    if (!reading) continue;
    weekFractions(row.first_day, row.last_day, weeks).forEach((fraction, w) => {
      if (fraction === 0) return;
      const usd = mid(row) * fraction;
      readTotals[w]! += usd;
      if (!reading.issue) return;
      let history = issues.get(reading.issue);
      if (!history) {
        history = weeks.map(() => ({ total: zero(), publicUsd: 0, accounts: new Map(), ads: [] }));
        issues.set(reading.issue, history);
      }
      const cell = history[w]!;
      add(cell.total, row, fraction);
      if (row.public_body) cell.publicUsd += usd;
      const account = cell.accounts.get(row.advertiser_id) ?? { name: row.advertiser_name.trim(), spend: zero() };
      add(account.spend, row, fraction);
      cell.accounts.set(row.advertiser_id, account);
      cell.ads.push({ row, usd });
    });
  }

  const describe = (name: string, history: IssueWeek[], w: number): WeeklyIssue => {
    const cell = history[w]!;
    const examples = new Map<string, WeeklyIssue['examples'][number]>();
    for (const { row } of [...cell.ads].sort((a, b) => b.usd - a.usd || a.row.reading_id.localeCompare(b.row.reading_id))) {
      const quote = readings[row.reading_id]?.quote;
      // Un ejemplo por cuenta: muestra variedad y no la misma pieza repetida.
      if (!quote || examples.has(row.advertiser_id) || examples.size >= MAX_EXAMPLES) continue;
      examples.set(row.advertiser_id, { account: row.advertiser_name.trim(), evidence_quote: quote, url: row.ad_url });
    }
    return {
      name: name.charAt(0).toUpperCase() + name.slice(1),
      spend: range(cell.total),
      account_count: cell.accounts.size,
      accounts: [...cell.accounts]
        .sort((a, b) => mid(b[1].spend) - mid(a[1].spend))
        .slice(0, MAX_ACCOUNTS)
        .map(([id, a]) => ({ id, name: a.name, spend: range(a.spend) })),
      // Solo hasta la semana mostrada: ver octubre no debe revelar lo que pasó en noviembre.
      history: history.slice(0, w + 1).map((h) => {
        const r = range(h.total);
        return { ars_midpoint: r.ars_midpoint, usd_midpoint: r.usd_midpoint };
      }),
      examples: [...examples.values()],
    };
  };

  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const grows = (history: IssueWeek[], w: number) => {
    const cell = history[w]!;
    const usd = mid(cell.total);
    const before = sum(readTotals.slice(0, w));
    if (before === 0 || usd < GROWTH.minUsd || cell.accounts.size < GROWTH.minAccounts) return false;
    if (Math.max(...[...cell.accounts.values()].map((a) => mid(a.spend))) > usd * GROWTH.maxAccountShare) return false;
    const past = sum(history.slice(0, w).map((h) => mid(h.total))) / before;
    return usd / readTotals[w]! >= GROWTH.factor * past;
  };

  return {
    last_updated: input.updatedAt,
    models: input.models,
    milestones: input.milestones ?? [],
    weeks: weeks.map((week, w) => {
      const groups = input.groups.filter((g) => g.week === week);
      const total = zero();
      for (const g of groups) add(total, g);
      const active = [...issues].filter(([, history]) => mid(history[w]!.total) > 0);
      const bySpend = active.sort((a, b) => mid(b[1][w]!.total) - mid(a[1][w]!.total));
      const growing = bySpend
        .filter(([, history]) => grows(history, w))
        .sort((a, b) => b[1][w]!.accounts.size - a[1][w]!.accounts.size);
      const growingNames = new Set(growing.map(([name]) => name));
      const others = bySpend.filter(([name]) => !growingNames.has(name));
      const mostlyPublic = ([, history]: [string, IssueWeek[]]) => history[w]!.publicUsd > mid(history[w]!.total) / 2;
      const list = (entries: Array<[string, IssueWeek[]]>) =>
        entries.slice(0, TOP_ISSUES).map(([name, history]) => describe(name, history, w));
      const issueSpend = sum(active.map(([, history]) => mid(history[w]!.total)));
      return {
        start: week,
        end: iso(time(week) + 6 * DAY),
        spend: range(total),
        ad_count: sum(groups.map((g) => g.ad_count)),
        groups: groups
          .map((g) => ({ group: g.group, spend: range(g), ad_count: g.ad_count }))
          .sort((a, b) => b.spend.usd_midpoint - a.spend.usd_midpoint),
        unlinked_kinds: input.kinds
          .filter((k) => k.week === week)
          .map((k) => ({ kind: k.kind, spend: range(k) }))
          .sort((a, b) => b.spend.usd_midpoint - a.spend.usd_midpoint),
        read_share: mid(total) > 0 ? Math.min(1, readTotals[w]! / mid(total)) : 0,
        issue_share: readTotals[w]! > 0 ? issueSpend / readTotals[w]! : 0,
        issue_count: active.length,
        growing: list(growing),
        top: list(others.filter((entry) => !mostlyPublic(entry))),
        top_public: list(others.filter(mostlyPublic)),
      };
    }),
  };
}
