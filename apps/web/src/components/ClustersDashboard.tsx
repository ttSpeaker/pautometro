import React, { useMemo } from 'react';
import { AccountName } from './AccountName';
import { useStore } from '@nanostores/react';
import { $currency, $window, type TimeWindow } from '../stores/filterStore';
import type { ClustersData } from '@gastos/shared';
import { ExportButton, type ExportRow } from './ExportButton';

interface Props {
  initialData: ClustersData;
  accountPages: string[];
}

export interface CommercialIntermediaryItem {
  advertiser_id: string;
  platform: string;
  platform_id: string;
  name: string;
  total_spend_usd: number;
  spend_min_usd: number;
  spend_max_usd: number;
  total_spend_ars?: number;
  spend_min_ars?: number;
  spend_max_ars?: number;
  ads_count: number;
  avg_ticket_usd: number;
  avg_ticket_ars?: number;
  top_regions: string[];
  official_library_url: string;
}

export interface EmergingUnlistedTargetItem {
  name: string;
  ads_count: number;
  estimated_spend_usd: number;
  estimated_spend_ars?: number;
  dominant_stance: 'for' | 'against' | 'neutral';
  top_advertisers: string[];
}

export interface PaidPollsterItem {
  advertiser_id: string;
  name: string;
  platform: string;
  ads_count: number;
  total_spend_usd: number;
  total_spend_ars?: number;
  sample_quote: string;
  official_library_url: string;
}

export function classifyUnverifiedSubtype(name: string): string {
  if (/\b(Fundaci[oó]n|Asociaci[oó]n|Sindicato|Cooperativa|Greenpeace|AMET)\b/i.test(name)) {
    return 'ONG / Sindicato / Coop';
  }
  if (/\b(Municipalidad|Municipio|Comuna|Concejo)\b/i.test(name)) {
    return 'Municipio / Estado local';
  }
  if (/(\bA\.?\s*P\.?\b|\b(Alianza|Partido|Frente|Uni[oó]n)\b)/i.test(name)) {
    return 'Alianza / Partido sin mapear';
  }
  if (/(\bS\.?R\.?L\.?\b|\bS\.?A\.?S\.?\b|\bS\.?A\.?\b|\b(Media|Consult|Iprospect|25WATTS)\b)/i.test(name)) {
    return 'Agencia / Empresa';
  }
  return 'Página / Operador opaco';
}

const WINDOW_LABELS: Record<TimeWindow, string> = {
  '7d': 'Últimos 7 días',
  '30d': 'Últimos 30 días',
  '90d': 'Últimos 90 días',
  all: 'Histórico',
};

export const ClustersDashboard: React.FC<Props> = ({ initialData, accountPages }) => {
  const pages = useMemo(() => new Set(accountPages), [accountPages]);
  const currency = useStore($currency, { ssr: 'initial' });
  const activeWindow = useStore($window, { ssr: 'initial' });

  const formatMoney = (val: number) => {
    if (currency === 'usd') {
      return `USD ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(val))}`;
    }
    return `ARS ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(val))}`;
  };

  const currentUnverified = useMemo(() => {
    if (initialData.by_window && initialData.by_window[activeWindow]) {
      return initialData.by_window[activeWindow]!.unverified_top_20;
    }
    return initialData.unverified_top_20;
  }, [initialData, activeWindow]);

  const commercialIntermediaries: CommercialIntermediaryItem[] = useMemo(() => {
    return (
      (initialData as any).commercial_intermediaries ||
      (initialData.by_window && (initialData.by_window[activeWindow] as any)?.commercial_intermediaries) ||
      []
    );
  }, [initialData, activeWindow]);

  const emergingTargets: EmergingUnlistedTargetItem[] = useMemo(() => {
    return (
      (initialData as any).emerging_unlisted_targets ||
      (initialData.by_window && (initialData.by_window[activeWindow] as any)?.emerging_unlisted_targets) ||
      []
    );
  }, [initialData, activeWindow]);

  const paidPollsters: PaidPollsterItem[] = useMemo(() => {
    return (
      (initialData as any).paid_pollsters ||
      (initialData.by_window && (initialData.by_window[activeWindow] as any)?.paid_pollsters) ||
      []
    );
  }, [initialData, activeWindow]);

  const totalGroupSpend = useMemo(() => {
    return commercialIntermediaries.reduce((acc, item) => {
      const val =
        currency === 'usd'
          ? item.total_spend_usd
          : item.total_spend_ars ?? item.total_spend_usd * 1200;
      return acc + val;
    }, 0);
  }, [commercialIntermediaries, currency]);

  const totalGroupAds = useMemo(() => {
    return commercialIntermediaries.reduce((acc, item) => acc + item.ads_count, 0);
  }, [commercialIntermediaries]);

  const avgTicketGroup = useMemo(() => {
    return totalGroupAds > 0 ? Math.round(totalGroupSpend / totalGroupAds) : 0;
  }, [totalGroupSpend, totalGroupAds]);

  // Sin monto en ARS de origen se exporta vacío, no la conversión aproximada de la vista
  const getIntermediaryRows = (): ExportRow[] =>
    commercialIntermediaries.map((item, idx) => ({
      posicion: idx + 1,
      anunciante_id: item.advertiser_id,
      anunciante: item.name,
      plataforma: item.platform,
      anuncios: item.ads_count,
      gasto_usd_min: item.spend_min_usd,
      gasto_usd_max: item.spend_max_usd,
      gasto_usd_punto_medio: item.total_spend_usd,
      gasto_ars_min: item.spend_min_ars,
      gasto_ars_max: item.spend_max_ars,
      gasto_ars_punto_medio: item.total_spend_ars,
      ticket_promedio_usd: item.avg_ticket_usd,
      ticket_promedio_ars: item.avg_ticket_ars,
      regiones_principales: item.top_regions.join(' | '),
      url_biblioteca_oficial: item.official_library_url,
      actualizado: initialData.last_updated,
    }));

  const getUnverifiedRows = (): ExportRow[] =>
    currentUnverified.map((adv, idx) => ({
      posicion: idx + 1,
      anunciante_id: adv.id,
      anunciante: adv.name,
      tipo_inferido: classifyUnverifiedSubtype(adv.name),
      plataforma: adv.platform,
      ventana: initialData.by_window?.[activeWindow] ? activeWindow : 'all',
      anuncios: adv.ad_count,
      gasto_usd_min: adv.spend_usd_min,
      gasto_usd_max: adv.spend_usd_max,
      gasto_usd_punto_medio: adv.spend_usd_midpoint,
      gasto_ars_min: adv.spend_ars_min,
      gasto_ars_max: adv.spend_ars_max,
      gasto_ars_punto_medio: adv.spend_ars_midpoint,
      url_biblioteca_oficial: adv.official_url,
      actualizado: initialData.last_updated,
    }));

  const hasClusters = initialData.layer_a.length > 0 || initialData.layer_c.length > 0;

  const findSharedPrefix = (names: string[]): string | null => {
    if (!names || names.length < 2) return null;
    const tokenized = names.map((n) => n.trim().split(/\s+/));
    const firstTokens = tokenized[0];
    if (!firstTokens || firstTokens.length === 0) return null;
    const firstWord = firstTokens[0];
    if (!firstWord || firstWord.length < 4) return null;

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

    if (names.length === 2 && !prefix.includes(' ')) {
      return null;
    }

    return prefix;
  };

  const generateDescriptiveClusterTitle = (
    cl: ClustersData['layer_a'][0],
    layer: 'a' | 'c'
  ): string => {
    if (cl.label && !cl.label.includes('metadatos duros #') && !cl.label.includes('no oficial #')) {
      return cl.label;
    }

    const count = cl.members.length;
    const sortedMembers = [...cl.members].sort(
      (a, b) => (b.spend_usd_midpoint || 0) - (a.spend_usd_midpoint || 0)
    );

    const official = sortedMembers.find((m) => m.is_official);
    if (official) {
      return `Red con cuenta oficial: ${official.name} · ${count} ${count === 1 ? 'cuenta' : 'cuentas'}`;
    }

    const entityName =
      (cl.metrics?.['entity_name'] as string | undefined) ??
      cl.label.match(/(?:sobre|contra|a favor de|vinculada a)\s+([^·]+)/i)?.[1]?.trim();

    if ((layer === 'c' || cl.metrics?.['entity_name']) && entityName) {
      const rawStance = cl.primary_stance;
      let stance: 'for' | 'against' | 'neutral' = 'neutral';

      if (rawStance === 'for') {
        stance = 'for';
      } else if (rawStance === 'against') {
        stance = 'against';
      } else if (rawStance === 'neutral') {
        stance = 'neutral';
      } else {
        if (cl.label.includes('a favor') || cl.label.includes('a favor de')) {
          stance = 'for';
        } else if (cl.label.includes('en contra') || cl.label.includes('contra')) {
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

    const prefix = findSharedPrefix(cl.members.map((m) => m.name));
    if (prefix && prefix.length >= 4) {
      return `Red «${prefix}» · ${count} páginas`;
    }

    const top2 = sortedMembers.slice(0, 2).map((m) => m.name.trim());
    if (top2.length === 2) {
      return `Red ${top2[0]} y ${top2[1]} · ${count} cuentas`;
    }
    if (top2.length === 1) {
      return `Red ${top2[0]} · 1 cuenta`;
    }

    return `Red · ${count} cuentas`;
  };

  const renderClusterLabel = (cl: ClustersData['layer_a'][0], layer: 'a' | 'c') => {
    const rawLabel = generateDescriptiveClusterTitle(cl, layer);
    const entityId = (cl.metrics?.['entity_id'] as string | undefined) ?? null;
    const entityName = (cl.metrics?.['entity_name'] as string | undefined) ?? null;

    if (entityId && entityName && rawLabel.includes(entityName)) {
      const idx = rawLabel.indexOf(entityName);
      const before = rawLabel.slice(0, idx);
      const after = rawLabel.slice(idx + entityName.length);
      return (
        <>
          {before}
          <a
            href={`/entidad/${entityId}`}
            className="text-blue-700 hover:underline font-bold"
          >
            {entityName}
          </a>
          {after}
        </>
      );
    }

    const bracketMatch = rawLabel.match(/\[([a-z0-9_-]+)\]/);
    if (bracketMatch && bracketMatch[1]) {
      const slug = bracketMatch[1];
      const displayName = entityName ?? slug.split('-').map((s) => s.charAt(0).toUpperCase() + s.slice(1)).join(' ');
      const [before, ...afterParts] = rawLabel.split(bracketMatch[0]);
      const after = afterParts.join(bracketMatch[0]);
      return (
        <>
          {before}
          <a
            href={`/entidad/${slug}`}
            className="text-blue-700 hover:underline font-bold"
          >
            {displayName}
          </a>
          {after}
        </>
      );
    }

    return rawLabel;
  };

  const renderClusterCard = (cl: ClustersData['layer_a'][0], layer: 'a' | 'c') => {
    const totalUsd = cl.members.reduce((acc, m) => acc + (m.spend_usd_midpoint || 0), 0);
    const totalArs = cl.members.reduce((acc, m) => acc + (m.spend_ars_midpoint || 0), 0);
    const totalSpend = currency === 'usd' ? totalUsd : totalArs;

    const rawStance = cl.primary_stance;
    let stance: 'for' | 'against' | 'neutral' = 'neutral';
    if (rawStance === 'for') {
      stance = 'for';
    } else if (rawStance === 'against') {
      stance = 'against';
    } else if (rawStance === 'neutral') {
      stance = 'neutral';
    } else {
      if (cl.label.includes('a favor') || cl.label.includes('a favor de')) {
        stance = 'for';
      } else if (cl.label.includes('en contra') || cl.label.includes('contra')) {
        stance = 'against';
      } else {
        stance = 'neutral';
      }
    }

    const relationText =
      layer === 'a'
        ? `Evidencia: ${(cl.metrics?.['evidence'] as string | undefined) || 'ver metodología'}`
        : stance === 'neutral'
        ? 'Coincidencia: pautan sobre el mismo actor'
        : 'Coincidencia: pautan sobre el mismo actor con la misma postura';

    const sortedMembers = [...cl.members].sort((a, b) => {
      const spendA = currency === 'usd' ? (a.spend_usd_midpoint || 0) : (a.spend_ars_midpoint || 0);
      const spendB = currency === 'usd' ? (b.spend_usd_midpoint || 0) : (b.spend_ars_midpoint || 0);
      return spendB - spendA;
    });

    return (
      <div key={cl.id} className="p-4 border border-slate-200 rounded bg-[#FCFCFD] flex flex-col">
        <div>
          <div className="flex items-start justify-between gap-3 mb-1.5">
            <div className="font-bold text-sm text-slate-900 leading-snug">
              {renderClusterLabel(cl, layer)}
            </div>
            <div className="text-right flex-shrink-0">
              <div className="font-bold text-sm font-mono text-slate-900 tabular-nums">
                {formatMoney(totalSpend)}
              </div>
              <div className="text-[10px] text-slate-500 font-mono">
                Monto total acumulado
              </div>
            </div>
          </div>
          <div className="text-xs text-slate-500 mb-3 font-medium">
            {relationText}
          </div>
        </div>
        <ul className="mt-4 text-xs space-y-1.5 divide-y divide-slate-100 border-t border-slate-100 pt-2">
          {sortedMembers.map((m) => (
            <li key={m.advertiser_id} className="pt-1.5 flex justify-between items-center">
              <span className="font-medium text-slate-800 inline-flex items-center gap-1.5">
                <AccountName id={m.advertiser_id} name={m.name} pages={pages} />
                {m.is_official && (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-300">
                    Oficial
                  </span>
                )}
              </span>
              <span className="font-mono text-slate-600 tabular-nums">
                {formatMoney(currency === 'usd' ? m.spend_usd_midpoint : m.spend_ars_midpoint)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  };

  return (
    <div className="space-y-12 sm:space-y-16">
      {/* 1. SECCIÓN SUPERIOR: Redes y coincidencias entre cuentas */}
      <section className="bg-white border border-slate-200 rounded p-4 sm:p-6">
        <div className="border-b border-slate-200 pb-4 mb-6">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Redes y Coincidencias entre Cuentas
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
            Agrupaciones algorítmicas de anunciantes según dos capas complementarias: <b>Redes por Vínculo Directo</b> (mismo financiador declarado o textos idénticos con hasta 14 días de diferencia) y <b>Cuentas con Postura Similar</b> (pautan sobre los mismos actores con la misma postura). La segunda describe una coincidencia de contenido: no prueba coordinación ni financiamiento común.
          </p>
        </div>

        {!hasClusters ? (
          <div className="bg-slate-50 border border-slate-200 rounded p-6 text-center">
            <p className="text-sm font-semibold text-slate-800 mb-1">
              Sin redes automáticas en la muestra actual
            </p>
            <p className="text-xs text-slate-500 max-w-2xl mx-auto">
              El motor de agrupamiento requiere al menos 2 anunciantes distintos que compartan financiador declarado, anuncios idénticos en una ventana de 14 días (Vínculo Directo), o vectores de inversión con correlación ≥ 0,80 y al menos 3 anuncios clasificados (Cuentas con Postura Similar).
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {/* Capa A: Redes por Vínculo Directo */}
            {initialData.layer_a.length > 0 && (
              <div>
                <div className="mb-3">
                  <h3 className="text-base font-bold text-slate-900 tracking-tight">
                    Redes por Vínculo Directo
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Cuentas con el mismo financiador declarado en Meta o con textos idénticos publicados con hasta 14 días de diferencia.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {initialData.layer_a.map((cl) => renderClusterCard(cl, 'a'))}
                </div>
              </div>
            )}

            {/* Capa C: Cuentas con postura similar */}
            {initialData.layer_c.length > 0 && (
              <div>
                <div className="mb-3">
                  <h3 className="text-base font-bold text-slate-900 tracking-tight">
                    Cuentas con Postura Similar
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Cuentas no oficiales cuyo gasto analizado se dirige a los mismos actores con la misma postura (mínimo 3 textos distintos por cuenta). No se conoce vínculo entre ellas.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {initialData.layer_c.map((cl) => renderClusterCard(cl, 'c'))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. SECCIÓN INTERMEDIA: Dossier de Agencias e Intermediarios Comerciales */}
      <section className="bg-white border border-slate-200 rounded overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                Agencias e Intermediarios Comerciales
              </h2>
              <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
                Consultoras, productoras y agencias de medios (SRL, SAS, S.A.) que compran publicidad política a nombre propio en plataformas digitales.
              </p>
            </div>
            <div className="flex items-center gap-3 flex-shrink-0">
              <span className="text-xs text-slate-400 font-mono">
                Top {commercialIntermediaries.length} firmas comerciales
              </span>
              <ExportButton
                dataset="agencias-comerciales"
                getRows={getIntermediaryRows}
                disabled={commercialIntermediaries.length === 0}
              />
            </div>
          </div>
        </div>

        {/* Franja de KPIs resumida del grupo */}
        <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 py-4 bg-slate-50/50">
          <div className="px-4 sm:px-6 py-2">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Inversión Acumulada
            </h3>
            <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              {formatMoney(totalGroupSpend)}
            </p>
            <p className="text-xs text-slate-500 mt-1 font-mono">
              Invertido por intermediarios comerciales
            </p>
          </div>
          <div className="px-4 sm:px-6 py-2">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Firmas Detectadas
            </h3>
            <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              {commercialIntermediaries.length}
            </p>
            <p className="text-xs text-slate-500 mt-1 font-mono">
              Empresas registradas como compradores
            </p>
          </div>
          <div className="px-4 sm:px-6 py-2">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1 whitespace-nowrap">
              Ticket Promedio
            </h3>
            <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              {formatMoney(avgTicketGroup)} <span className="text-xs font-normal text-slate-500">/ aviso</span>
            </p>
            <p className="text-xs text-slate-500 mt-1 font-mono">
              Sobre {new Intl.NumberFormat('es-AR').format(totalGroupAds)} anuncios totales
            </p>
          </div>
        </div>

        {/* Vista Móvil (< 768px): Filas apiladas sin scroll horizontal */}
        <div className="md:hidden divide-y divide-slate-100">
          {commercialIntermediaries.map((item, idx) => {
            const mid =
              currency === 'usd'
                ? item.total_spend_usd
                : item.total_spend_ars ?? item.total_spend_usd * 1200;
            const min =
              currency === 'usd'
                ? item.spend_min_usd
                : item.spend_min_ars ?? item.spend_min_usd * 1200;
            const max =
              currency === 'usd'
                ? item.spend_max_usd
                : item.spend_max_ars ?? item.spend_max_usd * 1200;
            const ticket =
              currency === 'usd'
                ? item.avg_ticket_usd
                : item.avg_ticket_ars ?? item.avg_ticket_usd * 1200;

            return (
              <div key={item.advertiser_id} className="p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="font-mono text-xs font-bold text-slate-400 mt-0.5 w-5 flex-shrink-0">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 text-sm leading-tight break-words">
                        <AccountName id={item.advertiser_id} name={item.name} pages={pages} />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px] font-mono text-slate-500">
                        <span className="uppercase font-semibold text-slate-700">
                          {item.platform}
                        </span>
                        <span>· {new Intl.NumberFormat('es-AR').format(item.ads_count)} avisos</span>
                        <span className="whitespace-nowrap">· {formatMoney(ticket)}/aviso</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right flex-shrink-0">
                    <div className="font-bold text-slate-900 font-mono text-sm tabular-nums">
                      {formatMoney(mid)}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono whitespace-nowrap">
                      Rango: {formatMoney(min)} – {formatMoney(max)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[11px] text-slate-400 font-mono mr-0.5">Jurisdicciones:</span>
                    {item.top_regions.map((r) => (
                      <span
                        key={r}
                        className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200"
                      >
                        {r}
                      </span>
                    ))}
                  </div>
                  {item.official_library_url && (
                    <a
                      href={item.official_library_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-700 hover:underline font-medium whitespace-nowrap"
                    >
                      Ver registro &rarr;
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Vista Desktop (>= 768px): Tabla editorial completa */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider font-mono">
              <tr>
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4">Firma / Razón Social</th>
                <th className="py-3 px-4 text-center">Plataforma</th>
                <th className="py-3 px-4 text-center">Anuncios</th>
                <th className="py-3 px-4 text-right">Inversión Total</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Ticket Promedio</th>
                <th className="py-3 px-4">Jurisdicciones Principales</th>
                <th className="py-3 px-4 text-center">Registro Oficial</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {commercialIntermediaries.map((item, idx) => {
                const mid =
                  currency === 'usd'
                    ? item.total_spend_usd
                    : item.total_spend_ars ?? item.total_spend_usd * 1200;
                const min =
                  currency === 'usd'
                    ? item.spend_min_usd
                    : item.spend_min_ars ?? item.spend_min_usd * 1200;
                const max =
                  currency === 'usd'
                    ? item.spend_max_usd
                    : item.spend_max_ars ?? item.spend_max_usd * 1200;
                const ticket =
                  currency === 'usd'
                    ? item.avg_ticket_usd
                    : item.avg_ticket_ars ?? item.avg_ticket_usd * 1200;

                return (
                  <tr key={item.advertiser_id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3.5 px-4 text-center font-mono text-slate-400 font-bold">{idx + 1}</td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">
                        <AccountName id={item.advertiser_id} name={item.name} pages={pages} />
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono text-xs uppercase text-slate-600">
                      {item.platform}
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono text-xs text-slate-600 tabular-nums">
                      {new Intl.NumberFormat('es-AR').format(item.ads_count)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="font-bold text-slate-900 font-mono text-base tabular-nums">{formatMoney(mid)}</div>
                      <div className="text-xs text-slate-500 font-mono whitespace-nowrap">
                        Rango: {formatMoney(min)} – {formatMoney(max)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-slate-700 whitespace-nowrap">
                      <span className="font-semibold tabular-nums">{formatMoney(ticket)}</span>
                      <span className="text-xs text-slate-400 ml-1 font-normal">/aviso</span>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap gap-1">
                        {item.top_regions.map((r) => (
                          <span
                            key={r}
                            className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200"
                          >
                            {r}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono">
                      {item.official_library_url && (
                        <a
                          href={item.official_library_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-700 hover:underline font-semibold whitespace-nowrap"
                        >
                          Ver registro &rarr;
                        </a>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 3. SECCIÓN INFERIOR: Cuentas Sin Afiliación Verificada (Mobile Stacked + Desktop Table) */}
      <section className="bg-white border border-slate-200 rounded overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                Top Cuentas y Páginas Sin Afiliación Verificada
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Anunciantes registrados en Meta y Google Ads sin partido oficial registrado, ordenados por volumen de inversión.
              </p>
            </div>
            <div className="flex items-center gap-3 flex-shrink-0">
              <span className="text-xs text-slate-400 font-mono">{WINDOW_LABELS[activeWindow]} · {currency.toUpperCase()}</span>
              <ExportButton
                dataset="cuentas-sin-verificar"
                getRows={getUnverifiedRows}
                disabled={currentUnverified.length === 0}
              />
            </div>
          </div>
        </div>

        {/* Vista Móvil (< 768px): Filas apiladas sin scroll horizontal */}
        <div className="md:hidden divide-y divide-slate-100">
          {currentUnverified.map((adv, idx) => {
            const mid = currency === 'usd' ? adv.spend_usd_midpoint : adv.spend_ars_midpoint;
            const min = currency === 'usd' ? adv.spend_usd_min : adv.spend_ars_min;
            const max = currency === 'usd' ? adv.spend_usd_max : adv.spend_ars_max;
            const subtype = classifyUnverifiedSubtype(adv.name);

            return (
              <div key={adv.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="font-mono text-xs font-bold text-slate-400 mt-0.5 w-5 flex-shrink-0">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 text-sm leading-tight break-words">
                        <AccountName id={adv.id} name={adv.name} pages={pages} />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                          {subtype}
                        </span>
                        <span className="text-[11px] font-mono uppercase text-slate-500">
                          {adv.platform}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">
                          · {new Intl.NumberFormat('es-AR').format(adv.ad_count)} anuncios
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right flex-shrink-0">
                    <div className="font-bold text-slate-900 font-mono text-sm tabular-nums">
                      {formatMoney(mid)}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono whitespace-nowrap">
                      {formatMoney(min)} – {formatMoney(max)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-1.5 border-t border-slate-100">
                  {adv.official_url ? (
                    <a
                      href={adv.official_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-700 hover:underline font-medium"
                    >
                      Ver en biblioteca oficial &rarr;
                    </a>
                  ) : <span />}
                  <a
                    href={`https://github.com/ttSpeaker/pautometro/issues/new?title=Evidencia:%20${encodeURIComponent(adv.name)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-amber-800 hover:underline font-medium whitespace-nowrap"
                  >
                    Aportar dato &rarr;
                  </a>
                </div>
              </div>
            );
          })}
        </div>

        {/* Vista Desktop (>= 768px): Tabla tabular completa */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider font-mono">
              <tr>
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4">Nombre de la Página / Anunciante</th>
                <th className="py-3 px-4">Subtipo de Actor</th>
                <th className="py-3 px-4 text-center">Plataforma</th>
                <th className="py-3 px-4 text-center">Anuncios</th>
                <th className="py-3 px-4 text-right">Inversión Estimada</th>
                <th className="py-3 px-4 text-center">Verificación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {currentUnverified.map((adv, idx) => {
                const mid = currency === 'usd' ? adv.spend_usd_midpoint : adv.spend_ars_midpoint;
                const min = currency === 'usd' ? adv.spend_usd_min : adv.spend_ars_min;
                const max = currency === 'usd' ? adv.spend_usd_max : adv.spend_ars_max;
                const subtype = classifyUnverifiedSubtype(adv.name);

                return (
                  <tr key={adv.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3.5 px-4 text-center font-mono text-slate-400 font-bold">{idx + 1}</td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">
                        <AccountName id={adv.id} name={adv.name} pages={pages} />
                      </div>
                      {adv.official_url && (
                        <a
                          href={adv.official_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-700 hover:underline font-mono inline-block mt-0.5"
                        >
                          Ver registro en {adv.platform === 'meta' ? 'Meta' : 'Google'} &rarr;
                        </a>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
                        {subtype}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono text-xs uppercase text-slate-600">
                      {adv.platform}
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono text-xs text-slate-600 tabular-nums">
                      {new Intl.NumberFormat('es-AR').format(adv.ad_count)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="font-bold text-slate-900 font-mono text-base tabular-nums">{formatMoney(mid)}</div>
                      <div className="text-xs text-slate-500 font-mono whitespace-nowrap">
                        Rango oficial: {formatMoney(min)} – {formatMoney(max)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <a
                        href={`https://github.com/ttSpeaker/pautometro/issues/new?title=Evidencia:%20${encodeURIComponent(
                          adv.name
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center text-xs font-medium text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-2.5 py-1 rounded transition-colors whitespace-nowrap"
                        title="Aportá información o vínculos verificables para clasificar esta cuenta"
                      >
                        Aportar dato &rarr;
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Radar de Actores Emergentes (No Catalogados) */}
      <section className="bg-white border border-slate-200 rounded p-4 sm:p-6 space-y-4">
        <div className="border-b border-slate-200 pb-3 sm:pb-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
              Radar de Actores Emergentes (No Catalogados)
            </h2>
            <span className="text-xs text-slate-500 font-mono">
              Top 15 figuras y organismos detectados
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-3xl leading-relaxed">
            Candidatos locales, funcionarios y organismos públicos no incluidos en el catálogo oficial pero detectados por modelos de lenguaje natural al clasificar creatividades. El borde lateral indica la postura predominante de las campañas asociadas.
          </p>
        </div>

        {emergingTargets.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-xs font-mono">
            No se registran menciones a actores emergentes en este corte.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {emergingTargets.map((target, idx) => {
              const spend =
                currency === 'usd'
                  ? target.estimated_spend_usd
                  : target.estimated_spend_ars ?? target.estimated_spend_usd * 1200;

              const stanceBorderColor =
                target.dominant_stance === 'for'
                  ? 'border-l-[#059669]'
                  : target.dominant_stance === 'against'
                    ? 'border-l-[#DC2626]'
                    : 'border-l-[#64748B]';

              const stanceBadge =
                target.dominant_stance === 'for' ? (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-[#059669] border border-emerald-200 whitespace-nowrap">
                    A favor
                  </span>
                ) : target.dominant_stance === 'against' ? (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-red-50 text-[#DC2626] border border-red-200 whitespace-nowrap">
                    En contra
                  </span>
                ) : (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-slate-100 text-[#64748B] border border-slate-200 whitespace-nowrap">
                    Neutral
                  </span>
                );

              return (
                <div
                  key={target.name}
                  className={`bg-slate-50/60 border border-slate-200/80 border-l-4 ${stanceBorderColor} p-3 sm:p-3.5 rounded-sm flex flex-col justify-between space-y-2`}
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-mono text-xs text-slate-400 font-bold">#{idx + 1}</span>
                      <span className="font-bold text-sm text-slate-900 truncate flex-1" title={target.name}>
                        {target.name}
                      </span>
                      {stanceBadge}
                    </div>
                    <div className="flex items-baseline justify-between text-xs font-mono pt-1">
                      <span className="text-slate-500">Inversión estimada:</span>
                      <b className="text-slate-900 tabular-nums">{formatMoney(spend)}</b>
                    </div>
                    <div className="flex items-baseline justify-between text-xs font-mono">
                      <span className="text-slate-500">Avisos detectados:</span>
                      <span className="text-slate-700 tabular-nums">
                        {new Intl.NumberFormat('es-AR').format(target.ads_count)}
                      </span>
                    </div>
                  </div>

                  {target.top_advertisers && target.top_advertisers.length > 0 && (
                    <div className="pt-2 border-t border-slate-200/60 text-[11px] text-slate-500 truncate">
                      <span className="font-mono text-slate-400 block text-[10px] uppercase">Financiado por:</span>
                      <span className="text-slate-700 font-medium truncate block" title={target.top_advertisers.join(', ')}>
                        {target.top_advertisers.join(' · ')}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Encuestas y Sondeos Pagos en Redes */}
      <section className="bg-white border border-slate-200 rounded p-4 sm:p-6 space-y-4">
        <div className="border-b border-slate-200 pb-3 sm:pb-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
              Encuestas y Sondeos Pagos en Redes
            </h2>
            <span className="text-xs text-slate-500 font-mono">
              Top 10 firmas de opinión pública
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-3xl leading-relaxed">
            Páginas y consultoras que pagan pauta publicitaria para captación de respuestas electorales, estudios de clima social y sondeos de imagen. Relevamiento de volumen, gasto y mensajes principales.
          </p>
        </div>

        {paidPollsters.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-xs font-mono">
            No se registran anunciantes de sondeos en este corte.
          </div>
        ) : (
          <div className="overflow-x-auto -mx-4 sm:mx-0">
            <table className="w-full text-left text-sm border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-mono text-slate-500 uppercase tracking-wider bg-slate-50">
                  <th className="py-3 px-3 w-10 text-center">#</th>
                  <th className="py-3 px-3">Consultora / Página</th>
                  <th className="py-3 px-3 text-center">Plataforma</th>
                  <th className="py-3 px-3 text-center">Avisos</th>
                  <th className="py-3 px-3 text-right">Inversión</th>
                  <th className="py-3 px-3">Muestra Textual</th>
                  <th className="py-3 px-3 text-center">Transparencia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paidPollsters.map((pollster, idx) => {
                  const spend =
                    currency === 'usd'
                      ? pollster.total_spend_usd
                      : pollster.total_spend_ars ?? pollster.total_spend_usd * 1200;

                  return (
                    <tr key={pollster.advertiser_id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-3 text-center font-mono text-slate-400 font-bold">{idx + 1}</td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">
                          <AccountName id={pollster.advertiser_id} name={pollster.name} pages={pages} />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center font-mono text-xs uppercase text-slate-600">
                        {pollster.platform}
                      </td>
                      <td className="py-3 px-3 text-center font-mono text-xs text-slate-600 tabular-nums">
                        {new Intl.NumberFormat('es-AR').format(pollster.ads_count)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatMoney(spend)}
                      </td>
                      <td className="py-3 px-3 max-w-xs text-xs text-slate-600 italic leading-snug">
                        &ldquo;{pollster.sample_quote}&rdquo;
                      </td>
                      <td className="py-3 px-3 text-center whitespace-nowrap">
                        <a
                          href={pollster.official_library_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-700 hover:underline font-mono inline-flex items-center gap-1"
                        >
                          Ver registro &rarr;
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

export default ClustersDashboard;
