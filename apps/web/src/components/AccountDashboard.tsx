import React from 'react';
import { useStore } from '@nanostores/react';
import type { AccountDetail, AccountStance, ShownAdState, SpendRangeValues } from '@gastos/shared';
import { ACCOUNT_KIND_LABELS } from '../lib/accountKinds';
import { $currency } from '../stores/filterStore';
import { ExportButton, type ExportRow } from './ExportButton';

interface Props {
  account: AccountDetail;
}

const STANCES: Record<AccountStance, { label: string; bar: string; text: string }> = {
  for: { label: 'A favor', bar: 'bg-[#059669]', text: 'text-emerald-700' },
  against: { label: 'En contra', bar: 'bg-[#DC2626]', text: 'text-red-700' },
  favourable: { label: 'Neutral, lo deja bien parado', bar: 'bg-emerald-200', text: 'text-slate-700' },
  unfavourable: { label: 'Neutral, lo deja mal parado', bar: 'bg-red-200', text: 'text-slate-700' },
  other: { label: 'Neutral, ni una cosa ni la otra', bar: 'bg-slate-400', text: 'text-slate-700' },
  unread: { label: 'Neutral, efecto sin analizar', bar: 'bg-slate-300', text: 'text-slate-700' },
};

const NOT_VISIBLE: Record<Exclude<ShownAdState, 'visible'>, string> = {
  no_text: 'Video sin título ni texto a la vista.',
  removed: 'Google lo retiró por incumplir sus políticas.',
  unavailable: 'Google no lo pudo mostrar cuando lo miramos.',
};
/** Citas distintas que se muestran en el resumen; el resto se lee en cada aviso. */
const MAX_QUOTES = 5;

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const integer = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });

function formatMonth(month: string): string {
  const [year, number] = month.split('-');
  return `${MONTHS[Number(number) - 1] ?? number} ${year}`;
}

function formatDate(date: string | null): string {
  if (!date) return 'sin fecha';
  const [year, month, day] = date.split('-');
  return `${Number(day)}/${Number(month)}/${year}`;
}

/** Años cuando la serie es larga: 48 barras mensuales no se leen. */
const MAX_MONTHS = 18;
const MAX_ACTORS = 10;

type Period = SpendRangeValues & { label: string };

function groupByYear(months: AccountDetail['months']): Period[] {
  const years = new Map<string, Period>();
  for (const m of months) {
    const label = m.month.slice(0, 4);
    const year = years.get(label);
    if (!year) {
      years.set(label, { ...m, label });
      continue;
    }
    for (const key of ['ars_min', 'ars_midpoint', 'ars_max', 'usd_min', 'usd_midpoint', 'usd_max'] as const) {
      year[key] += m[key];
    }
  }
  return [...years.values()];
}

const countAds = (count: number) => `${integer.format(count)} ${count === 1 ? 'aviso' : 'avisos'}`;

export const AccountDashboard: React.FC<Props> = ({ account }) => {
  const currency = useStore($currency, { ssr: 'initial' });
  const isMeta = account.platform === 'meta';

  const pick = (s: SpendRangeValues) =>
    currency === 'usd'
      ? { min: s.usd_min, mid: s.usd_midpoint, max: s.usd_max }
      : { min: s.ars_min, mid: s.ars_midpoint, max: s.ars_max };
  const money = (value: number) => `${currency === 'usd' ? 'USD' : 'ARS'} ${integer.format(value)}`;
  const range = (s: SpendRangeValues) => `${money(pick(s).min)} – ${money(pick(s).max)}`;

  const total = pick(account.spend).mid;
  const share = (s: SpendRangeValues) => (total > 0 ? pick(s).mid / total : 0);
  const percent = (value: number) =>
    value > 0 && value < 0.01 ? 'menos del 1%' : `${Math.min(100, Math.round(value * 100))}%`;
  // Sin tope informado por la plataforma, el máximo se guarda igual al mínimo
  const adRange = (s: SpendRangeValues) =>
    s.ars_min > 0 && s.ars_min === s.ars_max ? 'mínimo oficial, sin tope informado' : range(s);
  const months: Period[] = account.months.map((m) => ({ ...m, label: formatMonth(m.month) }));
  const byYear = months.length > MAX_MONTHS;
  const renderPeriods = (periods: Period[]) => {
    const max = Math.max(1, ...periods.map((p) => pick(p).mid));
    return (
      <ul className="mt-4 space-y-2">
        {periods.map((p) => (
          <li key={p.label} className="grid grid-cols-[4.5rem_1fr] sm:grid-cols-[4.5rem_1fr_24rem] items-center gap-x-3 text-xs">
            <span className="text-slate-600">{p.label}</span>
            <span className="h-3 bg-slate-100">
              <span className="block h-3 bg-slate-800" style={{ width: `${(pick(p).mid / max) * 100}%` }} />
            </span>
            <span className="col-start-2 sm:col-start-3 text-slate-500">
              <b className="text-slate-900">{money(pick(p).mid)}</b> ({range(p)})
            </span>
          </li>
        ))}
      </ul>
    );
  };
  const shown = account.shown;
  const shownByUrl = new Map(shown?.ads.map((ad) => [ad.url, ad]));
  // Primero las citas que nombran a quien menciona el resumen
  const names = shown?.summary?.split(/[^\p{L}]+/u).slice(1).filter((word) => /^\p{Lu}\p{L}{3,}/u.test(word)) ?? [];
  const namesSomeone = (text: string | null) => names.some((name) => text?.toLowerCase().includes(name.toLowerCase()));
  const quotes = (shown?.ads ?? [])
    .filter((ad, i, all) => ad.text && all.findIndex((other) => other.text === ad.text) === i)
    .sort((a, b) => Number(namesSomeone(b.text)) - Number(namesSomeone(a.text)))
    .slice(0, MAX_QUOTES);
  const removed = shown?.ads.filter((ad) => ad.state === 'removed').length ?? 0;
  const maxActor = Math.max(1, ...account.actors.map((a) => pick(a).mid));

  const renderActor = (actor: AccountDetail['actors'][number]) => (
    <li key={actor.entity_id} className="py-3.5 space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span>
          <a href={`/entidad/${actor.entity_id}`} className="font-bold text-sm text-slate-900 hover:underline">{actor.name}</a>
          <span className="text-xs text-slate-500 ml-2">{countAds(actor.ad_count)}</span>
        </span>
        <span className="text-xs text-slate-500">
          <b className="text-sm text-slate-900">{money(pick(actor).mid)}</b> ({range(actor)})
        </span>
      </div>
      <div className="h-3 flex bg-slate-100">
        {actor.stances.map((s) => (
          <div
            key={s.stance}
            className={STANCES[s.stance].bar}
            style={{ width: `${(pick(s).mid / maxActor) * 100}%` }}
            title={`${STANCES[s.stance].label}: ${money(pick(s).mid)}. Rango oficial: ${range(s)}`}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
        {actor.stances.map((s) => (
          <li key={s.stance} className="inline-flex items-center gap-1.5">
            <span className={`w-2.5 h-2.5 ${STANCES[s.stance].bar}`} />
            {STANCES[s.stance].label}: <b className="text-slate-900">{money(pick(s).mid)}</b>
          </li>
        ))}
      </ul>
    </li>
  );

  const renderShown = (ad: NonNullable<AccountDetail['shown']>['ads'][number] | undefined) =>
    ad && (
      <p className={`text-sm my-2 leading-relaxed break-words ${ad.text ? 'text-slate-800' : 'text-slate-500'}`}>
        {ad.state === 'visible' ? ad.text : NOT_VISIBLE[ad.state]}
      </p>
    );

  const getExportRows = (): ExportRow[] =>
    account.top_ads.map((ad) => ({
      cuenta_id: account.id,
      cuenta: account.name,
      anuncio_id: ad.id,
      primer_aviso: ad.date,
      avisos_con_el_mismo_texto: ad.ad_count,
      gasto_usd_min: ad.spend.usd_min,
      gasto_usd_max: ad.spend.usd_max,
      gasto_ars_min: ad.spend.ars_min,
      gasto_ars_max: ad.spend.ars_max,
      texto: ad.text ?? shownByUrl.get(ad.url)?.text,
      actor: ad.reading?.entity_name,
      postura: ad.reading ? STANCES[ad.reading.stance].label : null,
      cita: ad.reading?.quote,
      modelo: ad.reading?.model_version,
      url_biblioteca_oficial: ad.url,
    }));

  return (
    <div className="space-y-10">
      <header>
        <p className="text-xs text-slate-500 mb-2">Cuenta anunciante · {isMeta ? 'Meta Ads' : 'Google Ads'}</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 break-words">{account.name}</h1>
        <p className="text-sm text-slate-700 mt-2">
          {account.entity ? (
            <>
              Vinculada a{' '}
              <a href={`/entidad/${account.entity.id}`} className="font-bold text-slate-900 hover:underline">
                {account.entity.name}
              </a>
              , según el{' '}
              <a href="https://github.com/ttSpeaker/pautometro/blob/main/data/entities.json" target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">
                catálogo de entidades
              </a>
              .
            </>
          ) : (
            'Fuera del catálogo: todavía no comprobamos con una fuente pública de quién es.'
          )}
        </p>
        {!account.entity && (
          <p className="text-sm text-slate-700 mt-1">
            <b className="text-slate-900">{ACCOUNT_KIND_LABELS[account.kind?.kind ?? 'unreviewed']}</b>
            {account.kind
              ? account.kind.kind === 'unidentified'
                ? ': la revisamos y sus avisos no aclaran de quién es.'
                : shown
                  ? ', según su nombre y los avisos que miramos.'
                : account.kind.quote
                  ? <>, según su nombre y sus avisos. Por ejemplo: «{account.kind.quote}»</>
                  : ', según el nombre de la cuenta.'
              : ': todavía no miramos cómo se presenta.'}
          </p>
        )}
        <a href={account.official_url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-blue-700 hover:underline mt-2 inline-block">
          Ver la cuenta en la biblioteca oficial de {isMeta ? 'Meta' : 'Google'} &rarr;
        </a>
      </header>

      <section className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-y border-slate-200 bg-white">
        <div className="px-4 sm:px-6 py-4">
          <h2 className="text-xs font-semibold text-slate-500 mb-1">Gasto estimado</h2>
          <p className="text-2xl font-extrabold text-slate-900 tabular-nums">{money(total)}</p>
          <p className="text-xs text-slate-500 mt-1">Rango oficial: {range(account.spend)}</p>
        </div>
        <div className="px-4 sm:px-6 py-4">
          <h2 className="text-xs font-semibold text-slate-500 mb-1">Avisos</h2>
          <p className="text-2xl font-extrabold text-slate-900 tabular-nums">{integer.format(account.ad_count)}</p>
          <p className="text-xs text-slate-500 mt-1">
            Iniciados del {formatDate(account.first_ad)} al {formatDate(account.last_ad)}
          </p>
        </div>
        <div className="px-4 sm:px-6 py-4">
          <h2 className="text-xs font-semibold text-slate-500 mb-1">{isMeta ? 'Gasto analizado' : 'Avisos que miramos'}</h2>
          <p className="text-2xl font-extrabold text-slate-900 tabular-nums">
            {isMeta ? percent(share(account.analysed)) : shown ? integer.format(shown.ads.length) : 'Ninguno'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {isMeta ? `${countAds(account.analysed.ad_count)} leídos de manera automática`
              : shown ? 'Entre los de mayor gasto' : 'Google no publica el texto: hay que verlos uno por uno'}
          </p>
        </div>
      </section>

      {shown && (
        <section className="bg-white border border-slate-200 rounded p-4 sm:p-6">
          <h2 className="text-lg font-bold text-slate-900">Qué muestran sus avisos</h2>
          <p className="text-sm text-slate-800 mt-2">{shown.summary ?? 'Lo que vimos no alcanza para saber a quién promueven.'}</p>
          {quotes.length > 0 && (
            <ul className="mt-3 space-y-2 border-l border-slate-300 pl-3">
              {quotes.map((ad) => (
                <li key={ad.url} className="text-sm text-slate-700 break-words">
                  «{ad.text}»{' '}
                  <a href={ad.url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-blue-700 hover:underline whitespace-nowrap">
                    Ver aviso &rarr;
                  </a>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-slate-500 mt-4 max-w-3xl leading-relaxed">
            Miramos {countAds(shown.ads.length)} de {integer.format(account.ad_count)} en la biblioteca de Google el {formatDate(shown.reviewed_at)}, con ayuda de un modelo de IA ({shown.model_version}).
            {removed > 0 && ` Google había retirado ${removed} por incumplir sus políticas.`} Dice qué difunden, no quién los paga.{' '}
            <a href="/metodologia#avisos-de-google" className="text-blue-700 hover:underline">Cómo lo hacemos</a>
          </p>
        </section>
      )}

      {isMeta && (
        <section className="bg-white border border-slate-200 rounded p-4 sm:p-6">
          <h2 className="text-lg font-bold text-slate-900">Quién declara pagarla</h2>
          <p className="text-xs text-slate-500 mt-1">Financiador que Meta publica en cada aviso. Es una declaración de la propia cuenta.</p>
          <ul className="divide-y divide-slate-100 mt-3">
            {account.funders.map((funder) => (
              <li key={funder.name ?? ''} className="py-2.5 flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
                <span className="text-sm font-semibold text-slate-900 break-words min-w-0">
                  {funder.name ?? 'Sin financiador informado'}
                  <span className="text-xs font-normal text-slate-500 ml-2">{countAds(funder.ad_count)}</span>
                </span>
                <span className="text-xs text-slate-500 sm:text-right flex-shrink-0">
                  <b className="text-sm text-slate-900">{money(pick(funder).mid)}</b> ({range(funder)})
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded p-4 sm:p-6">
        <h2 className="text-lg font-bold text-slate-900">{byYear ? 'Gasto por año' : 'Gasto por mes'}</h2>
        <p className="text-xs text-slate-500 mt-1">
          Según la fecha de inicio de cada aviso.{isMeta && ' Los avisos de Meta se cuentan desde enero de 2026.'} Solo figuran los períodos con avisos.
        </p>
        {renderPeriods(byYear ? groupByYear(account.months) : months)}
        {byYear && (
          <details className="mt-4">
            <summary className="text-xs font-medium text-blue-700 cursor-pointer">Ver mes por mes</summary>
            {renderPeriods(months)}
          </details>
        )}
      </section>

      {isMeta && (
        <section className="bg-white border border-slate-200 rounded p-4 sm:p-6">
          <h2 className="text-lg font-bold text-slate-900">De quién hablan sus avisos</h2>
          <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
            Lectura automática del texto de los avisos. Cada uno cuenta para un solo actor, el principal.{' '}
            <a href="/metodologia" className="text-blue-700 hover:underline">Cómo se analiza</a>
          </p>
          {account.actors.length === 0 ? (
            <p className="text-sm text-slate-600 mt-4">
              {account.analysed.ad_count === 0
                ? 'Todavía no se analizaron los avisos de esta cuenta.'
                : 'Los avisos analizados no nombran a ningún actor del catálogo.'}
            </p>
          ) : (
            <>
              <ul className="divide-y divide-slate-100 mt-2">{account.actors.slice(0, MAX_ACTORS).map(renderActor)}</ul>
              {account.actors.length > MAX_ACTORS && (
                <details className="border-t border-slate-100 pt-3">
                  <summary className="text-xs font-medium text-blue-700 cursor-pointer">
                    Ver los {account.actors.length} actores
                  </summary>
                  <ul className="divide-y divide-slate-100">{account.actors.slice(MAX_ACTORS).map(renderActor)}</ul>
                </details>
              )}
            </>
          )}
          {account.analysed.ad_count > 0 && (
            <p className="text-xs text-slate-500 mt-3">
              Los avisos que no nombran a un actor del catálogo no aparecen en la lista. Sin analizar: {percent(Math.max(0, 1 - share(account.analysed)))} del gasto.
            </p>
          )}
        </section>
      )}

      <section className="bg-white border border-slate-200 rounded p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Avisos de mayor gasto</h2>
            <p className="text-xs text-slate-500 mt-1">
              {isMeta ? 'Los avisos con el mismo texto se muestran juntos y suman su gasto.' : 'Google no publica el texto de los avisos. Cuando figura, lo tomamos de su biblioteca.'}
            </p>
          </div>
          <ExportButton dataset={`cuenta-${account.platform}-${account.platform_id}`} getRows={getExportRows} />
        </div>
        <ul className="divide-y divide-slate-100">
          {account.top_ads.map((ad) => (
            <li key={ad.id} className="py-4">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs text-slate-500">
                <span>
                  {ad.ad_count > 1 ? `${countAds(ad.ad_count)}, el primero del ${formatDate(ad.date)}` : formatDate(ad.date)}
                </span>
                <span>
                  <b className="text-sm text-slate-900">{money(pick(ad.spend).mid)}</b> ({adRange(ad.spend)})
                </span>
              </div>
              {(ad.text || isMeta) && (
                <p className="text-sm text-slate-800 my-2 leading-relaxed break-words whitespace-pre-line">
                  {ad.text ? `${ad.text}${ad.text.length >= 279 ? '…' : ''}` : 'Texto no disponible: el aviso es solo imagen o video, o Meta lo retiró.'}
                </p>
              )}
              {renderShown(shownByUrl.get(ad.url))}
              {ad.reading && (
                <div className="text-xs text-slate-600 border-l border-slate-300 pl-3 my-2 space-y-1">
                  <p>
                    <a href={`/entidad/${ad.reading.entity_id}`} className="font-semibold text-slate-900 hover:underline">{ad.reading.entity_name}</a>
                    {' · '}
                    <span className={`font-semibold ${STANCES[ad.reading.stance].text}`}>{STANCES[ad.reading.stance].label}</span>
                  </p>
                  {ad.reading.quote && <p>Cita: “{ad.reading.quote}”</p>}
                  {ad.reading.model_version && <p className="text-slate-500">Modelo: {ad.reading.model_version}</p>}
                </div>
              )}
              <a href={ad.url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-blue-700 hover:underline">
                Ver en biblioteca oficial &rarr;
              </a>
            </li>
          ))}
        </ul>
      </section>

      <p className="text-center">
        <a
          href={`https://github.com/ttSpeaker/pautometro/issues/new?title=${encodeURIComponent(`Cuenta: ${account.name}`)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center px-4 py-2 border border-slate-300 text-xs font-medium rounded text-slate-700 bg-white hover:bg-slate-50"
        >
          Aportar una fuente o reportar un error
        </a>
      </p>
    </div>
  );
};

export default AccountDashboard;
