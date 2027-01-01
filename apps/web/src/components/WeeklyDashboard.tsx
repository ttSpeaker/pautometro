import React, { useMemo, useRef, useState } from 'react';
import { useStore } from '@nanostores/react';
import type { SpendRangeValues, WeeklyData, WeeklyGroup, WeeklyIssue } from '@gastos/shared';
import { $currency } from '../stores/filterStore';
import { AccountName } from './AccountName';
import { ExportButton, type ExportRow } from './ExportButton';
import { OutsideKinds } from './OutsideKinds';
import { useShowMore } from './useShowMore';

interface Props {
  initialData: WeeklyData;
  /** Períodos con fechas fijas; sus datos se piden al elegirlos. */
  periods: Array<{ id: string; name: string }>;
  accountPages: string[];
}

const GROUP_LABELS: Record<WeeklyGroup, string> = {
  politics: 'Partidos y dirigentes',
  state: 'Organismos públicos',
  media_and_foundations: 'Medios y fundaciones del catálogo',
  unlinked: 'Cuentas fuera del catálogo',
};

/** Con menos lectura que esto, los asuntos no representan la semana. */
const MIN_READ_SHARE = 0.15;

const day = (iso: string) => `${Number(iso.slice(8))}/${Number(iso.slice(5, 7))}`;
async function fetchOk(url: string): Promise<Response> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res;
}

const percent = (value: number) => value.toLocaleString('es-AR', { style: 'percent', maximumFractionDigits: 0 });

const IssueList: React.FC<{ title: string; issues: WeeklyIssue[]; render: (issue: WeeklyIssue) => React.ReactNode }> = ({ title, issues, render }) => {
  const [visible, showMore] = useShowMore(issues, 5, ['asunto', 'asuntos']);
  return (
    <div className="min-w-0">
      <h3 className="mb-3 text-sm font-bold text-slate-900">{title}</h3>
      {issues.length === 0 && <p className="text-sm text-slate-600">Sin asuntos esta semana.</p>}
      <ol>{visible.map(render)}</ol>
      {showMore}
    </div>
  );
};

export const WeeklyDashboard: React.FC<Props> = ({ initialData, periods, accountPages }) => {
  const currency = useStore($currency, { ssr: 'initial' });
  const [data, setData] = useState(initialData);
  const { weeks } = data;
  const [index, setIndex] = useState(weeks.length - 1);
  const [period, setPeriod] = useState<string | null>(null);
  const [status, setStatus] = useState<'ready' | 'loading' | 'error'>('ready');
  const requested = useRef<string | null>(null);

  const choosePeriod = async (id: string | null) => {
    requested.current = id;
    setStatus('loading');
    try {
      const next = id ? ((await (await fetchOk(`/semanas/${id}.json`)).json()) as WeeklyData) : initialData;
      // Si mientras tanto se eligió otro período, esta respuesta ya no va.
      if (requested.current !== id) return;
      setData(next);
      setIndex(next.weeks.length - 1);
      setPeriod(id);
      setStatus('ready');
    } catch {
      if (requested.current === id) setStatus('error');
    }
  };
  const week = weeks[index]!;
  const previous = weeks[index - 1];

  const money = (value: number) => `${currency.toUpperCase()} ${Math.round(value).toLocaleString('es-AR')}`;
  const mid = (s: Pick<SpendRangeValues, 'usd_midpoint' | 'ars_midpoint'>) => (currency === 'usd' ? s.usd_midpoint : s.ars_midpoint);
  const range = (s: SpendRangeValues) =>
    `Rango oficial: ${currency === 'usd' ? `${money(s.usd_min)} – ${money(s.usd_max)}` : `${money(s.ars_min)} – ${money(s.ars_max)}`}`;

  const pages = useMemo(() => new Set(accountPages), [accountPages]);
  const highest = Math.max(...weeks.map((w) => mid(w.spend)), 1);
  const change = previous && mid(previous.spend) > 0 ? mid(week.spend) / mid(previous.spend) - 1 : null;
  const highestTop = Math.max(...[...week.top, ...week.top_public].map((i) => mid(i.spend)), 1);

  const getExportRows = (): ExportRow[] =>
    weeks.flatMap((w) =>
      [...w.growing.map((i) => ({ ...i, grows: true })), ...[...w.top, ...w.top_public].map((i) => ({ ...i, grows: false }))].map((i) => ({
        semana_desde: w.start,
        semana_hasta: w.end,
        asunto: i.name,
        crece: i.grows ? 'si' : 'no',
        cuentas: i.account_count,
        gasto_usd_min: i.spend.usd_min,
        gasto_usd_max: i.spend.usd_max,
        gasto_usd_punto_medio: i.spend.usd_midpoint,
        gasto_ars_min: i.spend.ars_min,
        gasto_ars_max: i.spend.ars_max,
        gasto_ars_punto_medio: i.spend.ars_midpoint,
        cita: i.examples[0]?.evidence_quote,
        aviso: i.examples[0]?.url,
        modelos: data.models.join(' + '),
        actualizado: data.last_updated,
      }))
    );

  const details = (issue: WeeklyIssue) => (
    <details className="mt-1 text-xs text-slate-600">
      <summary className="min-h-[40px] inline-flex items-center cursor-pointer font-semibold text-blue-700 hover:underline">
        Qué cuentas y ejemplos
      </summary>
      <ul className="space-y-1 pb-3">
        {issue.accounts.map((a) => (
          <li key={a.id} className="flex justify-between gap-3">
            <span className="min-w-0 break-words"><AccountName id={a.id} name={a.name} pages={pages} /></span>
            <span className="whitespace-nowrap tabular-nums" title={range(a.spend)}>{money(mid(a.spend))}</span>
          </li>
        ))}
        {issue.account_count > issue.accounts.length && (
          <li className="text-slate-500">
            y {issue.account_count - issue.accounts.length} {issue.account_count - issue.accounts.length === 1 ? 'cuenta' : 'cuentas'} más
          </li>
        )}
      </ul>
      <ul className="space-y-2 border-t border-slate-100 pt-3">
        {issue.examples.map((e) => (
          <li key={e.url} className="break-words leading-relaxed">
            <b className="text-slate-900">{e.account}:</b> «{e.evidence_quote}»{' '}
            <a href={e.url} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline whitespace-nowrap">Ver aviso oficial</a>
          </li>
        ))}
      </ul>
    </details>
  );
  const accountsText = (n: number) => `${n} ${n === 1 ? 'cuenta' : 'cuentas'}`;
  const issueRow = (issue: WeeklyIssue) => (
    <li key={issue.name} className="border-t border-slate-100 pt-3">
      <div className="flex justify-between gap-3 text-sm font-bold text-slate-900">
        <span className="min-w-0 break-words">{issue.name}</span>
        <span className="whitespace-nowrap">{money(mid(issue.spend))}</span>
      </div>
      <div className="mt-1.5 h-2 bg-slate-100"><div className="h-full bg-blue-700" style={{ width: `${(mid(issue.spend) / highestTop) * 100}%` }} /></div>
      <p className="mt-1.5 text-xs text-slate-600">{range(issue.spend)} · {accountsText(issue.account_count)}</p>
      {details(issue)}
    </li>
  );

  return (
    <div className="space-y-5 tabular-nums">
      <section aria-label="Elegir semana" className="bg-white border border-slate-200 rounded-md p-4 sm:p-6">
        {periods.length > 0 && (
          <div role="group" aria-label="Período" className="mb-4 flex flex-wrap gap-2 border-b border-slate-100 pb-4">
            {[{ id: null, name: 'Últimas 12 semanas' }, ...periods].map((p) => (
              <button key={p.name} type="button" aria-pressed={p.id === period} onClick={() => choosePeriod(p.id)}
                className={`min-h-[40px] px-3 rounded border text-xs font-semibold cursor-pointer ${p.id === period ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'}`}>
                {p.name}
              </button>
            ))}
            <span role="status" className="self-center text-xs text-slate-600">
              {status === 'loading' ? 'Cargando…' : status === 'error' ? 'No se pudo cargar. Probá de nuevo.' : ''}
            </span>
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <button type="button" disabled={index === 0} onClick={() => setIndex(index - 1)}
            className="min-h-[40px] px-3 rounded border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:border-slate-400 disabled:text-slate-400 disabled:hover:border-slate-200 cursor-pointer disabled:cursor-default">
            Anterior
          </button>
          <h2 className="text-center text-sm sm:text-base font-bold text-slate-900" aria-live="polite">
            Semana del {day(week.start)} al {day(week.end)}
          </h2>
          <button type="button" disabled={index === weeks.length - 1} onClick={() => setIndex(index + 1)}
            className="min-h-[40px] px-3 rounded border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:border-slate-400 disabled:text-slate-400 disabled:hover:border-slate-200 cursor-pointer disabled:cursor-default">
            Siguiente
          </button>
        </div>

        <p className="mt-4 text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">{money(mid(week.spend))}</p>
        <p className="text-xs sm:text-sm text-slate-600">
          Gasto estimado. {range(week.spend)}.
          {change !== null && ` ${change >= 0 ? 'Subió' : 'Bajó'} ${percent(Math.abs(change))} frente a la semana anterior.`}
        </p>

        <div className="mt-4 flex h-28 items-end gap-1 border-b border-slate-300">
          {weeks.map((w, i) => (
            <button key={w.start} type="button" onClick={() => setIndex(i)} aria-pressed={i === index}
              aria-label={`Semana del ${day(w.start)} al ${day(w.end)}: ${money(mid(w.spend))}`}
              title={`${day(w.start)} al ${day(w.end)}: ${money(mid(w.spend))}. ${range(w.spend)}`}
              className="group flex h-full flex-1 flex-col justify-end cursor-pointer">
              {data.milestones.some((m) => w.start <= m.date && m.date <= w.end) && <span className="mx-auto mb-1 block h-2 w-2 shrink-0 rounded-full bg-orange-700" />}
              <span className={`block w-full ${i === index ? 'bg-blue-700' : 'bg-slate-300 group-hover:bg-slate-400'}`}
                style={{ height: `${(mid(w.spend) / highest) * 88}%` }} />
            </button>
          ))}
        </div>
        <div className="mt-1 flex gap-1 text-xs text-slate-500" aria-hidden="true">
          {weeks.map((w, i) => (
            <span key={w.start} className={`flex min-w-0 flex-1 justify-center whitespace-nowrap ${i === index ? 'font-bold text-slate-900' : (i - index) % 3 !== 0 ? 'invisible sm:visible' : ''}`}>
              {day(w.start)}
            </span>
          ))}
        </div>

        {data.milestones.length > 0 && (
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            {data.milestones.map((m) => {
              const at = weeks.findIndex((w) => w.start <= m.date && m.date <= w.end);
              if (at < 0) return null;
              return (
                <li key={m.date}>
                  <button type="button" onClick={() => setIndex(at)} className="min-h-[40px] font-semibold text-blue-700 underline cursor-pointer">
                    {day(m.date)}: {m.label}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-4">
          {week.groups.map((g) => (
            <div key={g.group}>
              <dt className="text-xs text-slate-600">{GROUP_LABELS[g.group]}</dt>
              <dd className="text-base sm:text-lg font-bold text-slate-900" title={range(g.spend)}>{money(mid(g.spend))}</dd>
              <dd className="text-xs text-slate-500">{percent(mid(g.spend) / (mid(week.spend) || 1))} del total</dd>
            </div>
          ))}
        </dl>
        <OutsideKinds
          rows={week.unlinked_kinds.map((k) => ({ kind: k.kind, value: mid(k.spend), detail: range(k.spend) }))}
          money={money}
        />
      </section>

      {week.read_share < MIN_READ_SHARE ? (
        <section className="bg-white border border-slate-200 rounded-md p-4 sm:p-6 text-sm text-slate-600">
          Todavía se leyeron muy pocos avisos de esta semana para mostrar sus asuntos. La lectura se hace por tandas.
        </section>
      ) : (
        <>
          <section className="bg-white border border-slate-200 rounded-md p-4 sm:p-6">
            <h2 className="text-lg font-bold text-slate-900">Asuntos que crecen</h2>
            <p className="mt-1 text-xs sm:text-sm text-slate-600">
              {previous
                ? 'Los mencionan cinco cuentas o más y su parte del gasto al menos duplica el promedio de las semanas anteriores.'
                : 'Es la primera semana de la serie: no hay con qué comparar.'}
            </p>
            {previous && week.growing.length === 0 && <p className="mt-3 text-sm text-slate-600">Ningún asunto cumplió las condiciones esta semana.</p>}
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {week.growing.map((issue) => {
                const top = Math.max(...issue.history.map(mid), 1);
                return (
                  <article key={issue.name} className="border border-slate-200 rounded-md p-4">
                    <h3 className="text-sm font-bold leading-snug text-slate-900">{issue.name}</h3>
                    <p className="mt-1 text-lg font-bold text-slate-900">{money(mid(issue.spend))}</p>
                    <p className="text-xs text-slate-600">{range(issue.spend)} · {accountsText(issue.account_count)}</p>
                    <div className="mt-3 flex h-12 items-end gap-0.5 border-b border-slate-300" role="img"
                      aria-label={`Gasto por semana: ${issue.history.map((h, i) => `${day(weeks[i]!.start)}, ${money(mid(h))}`).join('; ')}`}>
                      {weeks.map((w, i) => (
                        <span key={w.start} className="flex h-full flex-1 items-end" title={issue.history[i] && `Semana del ${day(w.start)}: ${money(mid(issue.history[i]!))}`}>
                          <span className={`block w-full ${i === index ? 'bg-orange-700' : 'bg-slate-300'}`}
                            style={{ height: issue.history[i] ? `${(mid(issue.history[i]!) / top) * 100}%` : 0 }} />
                        </span>
                      ))}
                    </div>
                    {details(issue)}
                  </article>
                );
              })}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-md p-4 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">En qué se gastó</h2>
                <p className="mt-1 max-w-2xl text-xs sm:text-sm text-slate-600">
                  El {percent(week.issue_share)} del gasto leído trata un asunto concreto; hay {week.issue_count} distintos. El resto pide el voto, presenta dirigentes o habla en general.
                </p>
              </div>
              <ExportButton dataset="semanas" getRows={getExportRows} />
            </div>
            <div className="mt-5 grid gap-x-8 gap-y-8 lg:grid-cols-2">
              <IssueList title="Lo que impulsan partidos, medios y otras cuentas" issues={week.top} render={issueRow} />
              <IssueList title="Lo que promocionan gobiernos y municipios" issues={week.top_public} render={issueRow} />
            </div>
          </section>
        </>
      )}

      <section className="text-xs sm:text-sm text-slate-600 leading-relaxed space-y-2 max-w-3xl">
        <h2 className="text-sm font-bold text-slate-900">Cómo leer estos datos</h2>
        <p>
          Meta y Google informan un rango de gasto por aviso, no lo que gastó cada día. Acá ese gasto se reparte en partes iguales entre los días en que el aviso estuvo activo. Las semanas recientes pueden cambiar cuando las plataformas actualizan sus datos.
        </p>
        <p>
          Los asuntos salen de los avisos de Meta con más gasto{week.read_share > 0 && `: los leídos reúnen el ${percent(week.read_share)} de esta semana`}. Un asunto cuenta si dos modelos de lenguaje ({data.models.join(' y ')}) lo encontraron por separado, cada uno con una cita textual. Los nombres son un resumen automático y a veces un mismo asunto queda dividido en dos. La lista de gobiernos y municipios reúne los asuntos pagados en su mayoría por organismos del catálogo o por cuentas que se presentan así en su nombre.
        </p>
        <p>Pagar un aviso sobre un asunto no indica una postura: puede apoyar, criticar o solo informar.</p>
      </section>
    </div>
  );
};

export default WeeklyDashboard;
