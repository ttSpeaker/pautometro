import React, { useMemo } from 'react';
import { AccountName } from './AccountName';
import { useStore } from '@nanostores/react';
import { $currency, $window, type TimeWindow } from '../stores/filterStore';
import type { ClustersData, OutsideKind } from '@gastos/shared';
import { ACCOUNT_KIND_LABELS } from '../lib/accountKinds';
import { useShowMore } from './useShowMore';
import { StanceGroups } from './StanceGroups';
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

/** Tipo según la revisión de cuentas; las vinculadas por regla ya tienen un actor del catálogo. */
const kindLabel = (adv: { kind?: OutsideKind | undefined }) => (adv.kind ? ACCOUNT_KIND_LABELS[adv.kind] : 'Vínculo sin verificar');

const WINDOW_LABELS: Record<TimeWindow, string> = {
  '7d': 'Últimos 7 días',
  '30d': 'Últimos 30 días',
  '90d': 'Últimos 90 días',
  all: 'Histórico',
};

const MemberList: React.FC<{
  members: ClustersData['layer_a'][0]['members'];
  currency: 'usd' | 'ars';
  pages: Set<string>;
  formatMoney: (val: number) => string;
}> = ({ members, currency, pages, formatMoney }) => {
  const [visible, showMore] = useShowMore(members, 5, ['cuenta', 'cuentas']);
  return (
    <>
      <ul className="text-xs divide-y divide-slate-100 border-t border-slate-100">
        {visible.map((m) => (
          <li key={m.advertiser_id} className="py-2 flex justify-between items-baseline gap-3">
            <span className="min-w-0 font-medium text-slate-800">
              <AccountName id={m.advertiser_id} name={m.name} pages={pages} />
              {m.is_official && <span className="ml-1.5 text-slate-500">(oficial)</span>}
            </span>
            <span className="text-slate-700 whitespace-nowrap">
              {formatMoney(currency === 'usd' ? m.spend_usd_midpoint : m.spend_ars_midpoint)}
            </span>
          </li>
        ))}
      </ul>
      {showMore && <div className="mt-2">{showMore}</div>}
    </>
  );
};

const SECTIONS = [
  { id: 'redes', label: 'Redes' },
  { id: 'posturas', label: 'A favor y en contra' },
  { id: 'agencias', label: 'Agencias' },
  { id: 'sin-verificar', label: 'Fuera del catálogo' },
  { id: 'nombrados', label: 'Más nombrados' },
  { id: 'encuestas', label: 'Encuestas' },
];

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
  const [visibleA, moreA] = useShowMore(initialData.layer_a, 6, ['red', 'redes']);
  const [visibleFirms, moreFirms] = useShowMore(commercialIntermediaries, 10, ['firma', 'firmas']);
  const [visibleUnverified, moreUnverified] = useShowMore(currentUnverified, 10, ['cuenta', 'cuentas']);
  const [visibleTargets, moreTargets] = useShowMore(emergingTargets, 6, ['nombre', 'nombres']);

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
      tipo: kindLabel(adv),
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

  const getStanceRows = (): ExportRow[] =>
    initialData.stance_groups.flatMap((group) =>
      (['for', 'against'] as const).flatMap((stance) =>
        group[stance].accounts.map((account) => ({
          espacio_id: group.id,
          espacio: group.name,
          postura: stance === 'for' ? 'a favor' : 'en contra',
          anunciante_id: account.id,
          anunciante: account.name,
          anuncios: account.spend.ad_count,
          gasto_usd_min: account.spend.usd_min,
          gasto_usd_max: account.spend.usd_max,
          gasto_usd_punto_medio: account.spend.usd_midpoint,
          gasto_ars_min: account.spend.ars_min,
          gasto_ars_max: account.spend.ars_max,
          gasto_ars_punto_medio: account.spend.ars_midpoint,
          cita: account.example?.quote,
          url_aviso: account.example?.url,
          modelo: account.example?.model_version ?? undefined,
          actualizado: initialData.last_updated,
        }))
      )
    );

  const hasClusters = initialData.layer_a.length > 0 || initialData.stance_groups.length > 0;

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
    cl: ClustersData['layer_a'][0]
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

    if (cl.metrics?.['entity_name'] && entityName) {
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

  const renderClusterLabel = (cl: ClustersData['layer_a'][0]) => {
    const rawLabel = generateDescriptiveClusterTitle(cl);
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

  const renderClusterCard = (cl: ClustersData['layer_a'][0]) => {
    const totalUsd = cl.members.reduce((acc, m) => acc + (m.spend_usd_midpoint || 0), 0);
    const totalArs = cl.members.reduce((acc, m) => acc + (m.spend_ars_midpoint || 0), 0);
    const totalSpend = currency === 'usd' ? totalUsd : totalArs;

    const relationText = `Evidencia: ${(cl.metrics?.['evidence'] as string | undefined) || 'ver metodología'}`;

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
              {renderClusterLabel(cl)}
            </div>
            <div className="text-right flex-shrink-0">
              <div className="font-bold text-sm text-slate-900 tabular-nums">
                {formatMoney(totalSpend)}
              </div>
              <div className="text-xs text-slate-500">
                Suma del grupo
              </div>
            </div>
          </div>
          <div className="text-xs text-slate-500 mb-3 font-medium">
            {relationText}
          </div>
        </div>
        <MemberList members={sortedMembers} currency={currency} pages={pages} formatMoney={formatMoney} />
      </div>
    );
  };

  return (
    <div className="space-y-10 sm:space-y-14">
      <nav aria-label="Secciones de la página" className="flex flex-wrap gap-2">
        {SECTIONS.map((section) => (
          <a key={section.id} href={`#${section.id}`} className="inline-flex min-h-[40px] items-center rounded border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-slate-400">
            {section.label}
          </a>
        ))}
      </nav>
      {/* 1. SECCIÓN SUPERIOR: Redes y coincidencias entre cuentas */}
      <section id="redes" className="scroll-mt-20 bg-white border border-slate-200 rounded p-4 sm:p-6">
        <div className="border-b border-slate-200 pb-4 mb-6">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Cuentas que coinciden entre sí
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
            Grupos armados de manera automática según lo que declaran y publican las cuentas: las que tienen un vínculo directo y las que hablan a favor o en contra de un mismo espacio.
          </p>
        </div>

        {!hasClusters ? (
          <div className="bg-slate-50 border border-slate-200 rounded p-6 text-center">
            <p className="text-sm font-semibold text-slate-800 mb-1">
              Sin redes automáticas en la muestra actual
            </p>
            <p className="text-xs text-slate-500 max-w-2xl mx-auto">
              El motor de agrupamiento requiere al menos 2 anunciantes distintos que compartan financiador declarado, anuncios idénticos en una ventana de 14 días (vínculo directo), o avisos analizados con postura a favor o en contra de un mismo espacio.
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {/* Capa A: Con vínculo directo */}
            {initialData.layer_a.length > 0 && (
              <div>
                <div className="mb-3">
                  <h3 className="text-base font-bold text-slate-900 tracking-tight">
                    Con vínculo directo
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Cuentas con el mismo financiador declarado en Meta o con textos idénticos publicados con hasta 14 días de diferencia.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {visibleA.map((cl) => renderClusterCard(cl))}
                </div>
                {moreA && <div className="mt-4">{moreA}</div>}
              </div>
            )}

            {/* A favor y en contra, por espacio político */}
            {initialData.stance_groups.length > 0 && (
              <div id="posturas" className="scroll-mt-20">
                <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 tracking-tight">
                      A favor y en contra de cada espacio
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5 max-w-3xl leading-relaxed">
                      Cuentas fuera del catálogo que pagaron avisos con una postura, según una lectura automática. Cada espacio junta al partido, sus dirigentes y los gobiernos que encabezan. El monto es el punto medio de esos avisos, no todo el gasto de la cuenta. Que dos cuentas coincidan no prueba que se coordinen ni quién las paga. Faltan los avisos que todavía no se analizaron.
                    </p>
                  </div>
                  <ExportButton dataset="a-favor-y-en-contra" getRows={getStanceRows} />
                </div>
                <StanceGroups groups={initialData.stance_groups} currency={currency} pages={pages} formatMoney={formatMoney} />
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. SECCIÓN INTERMEDIA: Dossier de Agencias y empresas que compran avisos */}
      <section id="agencias" className="scroll-mt-20 bg-white border border-slate-200 rounded overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                Agencias y empresas que compran avisos
              </h2>
              <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
                Consultoras, productoras y agencias de medios (SRL, SAS, S.A.) que compran publicidad política a nombre propio en plataformas digitales.
              </p>
            </div>
            <div className="flex items-center gap-3 flex-shrink-0">
              <span className="text-xs text-slate-500">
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
            <h3 className="text-xs font-semibold text-slate-500 mb-1">
              Gasto estimado
            </h3>
            <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              {formatMoney(totalGroupSpend)}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Punto medio de los rangos oficiales
            </p>
          </div>
          <div className="px-4 sm:px-6 py-2">
            <h3 className="text-xs font-semibold text-slate-500 mb-1">
              Firmas
            </h3>
            <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              {commercialIntermediaries.length}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Empresas registradas como compradores
            </p>
          </div>
          <div className="px-4 sm:px-6 py-2">
            <h3 className="text-xs font-semibold text-slate-500 mb-1 whitespace-nowrap">
              Promedio por aviso
            </h3>
            <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              {formatMoney(avgTicketGroup)} <span className="text-xs font-normal text-slate-500">/ aviso</span>
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Sobre {new Intl.NumberFormat('es-AR').format(totalGroupAds)} anuncios totales
            </p>
          </div>
        </div>

        {/* Vista Móvil (< 768px): Filas apiladas sin scroll horizontal */}
        <div className="md:hidden divide-y divide-slate-100">
          {visibleFirms.map((item, idx) => {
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
                    <span className="text-xs font-bold text-slate-500 mt-0.5 w-5 flex-shrink-0">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 text-sm leading-tight break-words">
                        <AccountName id={item.advertiser_id} name={item.name} pages={pages} />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-xs text-slate-500">
                        <span className="capitalize font-semibold text-slate-700">
                          {item.platform}
                        </span>
                        <span>· {new Intl.NumberFormat('es-AR').format(item.ads_count)} avisos</span>
                        <span className="whitespace-nowrap">· {formatMoney(ticket)}/aviso</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right flex-shrink-0">
                    <div className="font-bold text-slate-900 text-sm tabular-nums">
                      {formatMoney(mid)}
                    </div>
                  </div>
                </div>
                <p className="pl-[30px] text-xs text-slate-500">Rango oficial: {formatMoney(min)} – {formatMoney(max)}</p>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-xs text-slate-500 mr-0.5">Provincias:</span>
                    {item.top_regions.map((r) => (
                      <span
                        key={r}
                        className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200"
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
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4">Firma</th>
                <th className="py-3 px-4 text-center">Plataforma</th>
                <th className="py-3 px-4 text-center">Anuncios</th>
                <th className="py-3 px-4 text-right">Gasto estimado</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Promedio por aviso</th>
                <th className="py-3 px-4">Provincias principales</th>
                <th className="py-3 px-4 text-center">Registro oficial</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleFirms.map((item, idx) => {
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
                    <td className="py-3.5 px-4 text-center text-slate-500 font-bold">{idx + 1}</td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">
                        <AccountName id={item.advertiser_id} name={item.name} pages={pages} />
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-center text-xs capitalize text-slate-600">
                      {item.platform}
                    </td>
                    <td className="py-3.5 px-4 text-center text-xs text-slate-600 tabular-nums">
                      {new Intl.NumberFormat('es-AR').format(item.ads_count)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="font-bold text-slate-900 text-base tabular-nums">{formatMoney(mid)}</div>
                      <div className="text-xs text-slate-500 whitespace-nowrap">
                        Rango: {formatMoney(min)} – {formatMoney(max)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right text-slate-700 whitespace-nowrap">
                      <span className="font-semibold tabular-nums">{formatMoney(ticket)}</span>
                      <span className="text-xs text-slate-500 ml-1 font-normal">/aviso</span>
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
                    <td className="py-3.5 px-4 text-center">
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
        {moreFirms && <div className="p-3 border-t border-slate-100">{moreFirms}</div>}
      </section>

      {/* 3. SECCIÓN INFERIOR: Cuentas Sin Afiliación Verificada (Mobile Stacked + Desktop Table) */}
      <section id="sin-verificar" className="scroll-mt-20 bg-white border border-slate-200 rounded overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                Cuentas fuera del catálogo con más gasto
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Cuentas de Meta y Google que todavía no comprobamos de quién son. El tipo dice cómo se presentan, no quién está detrás.
              </p>
            </div>
            <div className="flex items-center gap-3 flex-shrink-0">
              <span className="text-xs text-slate-500">{WINDOW_LABELS[activeWindow]} · {currency.toUpperCase()}</span>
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
          {visibleUnverified.map((adv, idx) => {
            const mid = currency === 'usd' ? adv.spend_usd_midpoint : adv.spend_ars_midpoint;
            const min = currency === 'usd' ? adv.spend_usd_min : adv.spend_ars_min;
            const max = currency === 'usd' ? adv.spend_usd_max : adv.spend_ars_max;
            const subtype = kindLabel(adv);

            return (
              <div key={adv.id} className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="text-xs font-bold text-slate-500 mt-0.5 w-5 flex-shrink-0">
                      #{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 text-sm leading-tight break-words">
                        <AccountName id={adv.id} name={adv.name} pages={pages} />
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                          {subtype}
                        </span>
                        <span className="text-xs capitalize text-slate-500">
                          {adv.platform}
                        </span>
                        <span className="text-xs text-slate-500">
                          · {new Intl.NumberFormat('es-AR').format(adv.ad_count)} anuncios
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right flex-shrink-0">
                    <div className="font-bold text-slate-900 text-sm tabular-nums">
                      {formatMoney(mid)}
                    </div>
                  </div>
                </div>
                <p className="pl-[30px] text-xs text-slate-500">Rango oficial: {formatMoney(min)} – {formatMoney(max)}</p>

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
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4">Cuenta</th>
                <th className="py-3 px-4">Cómo se presenta</th>
                <th className="py-3 px-4 text-center">Plataforma</th>
                <th className="py-3 px-4 text-center">Anuncios</th>
                <th className="py-3 px-4 text-right">Gasto estimado</th>
                <th className="py-3 px-4 text-center">Verificación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleUnverified.map((adv, idx) => {
                const mid = currency === 'usd' ? adv.spend_usd_midpoint : adv.spend_ars_midpoint;
                const min = currency === 'usd' ? adv.spend_usd_min : adv.spend_ars_min;
                const max = currency === 'usd' ? adv.spend_usd_max : adv.spend_ars_max;
                const subtype = kindLabel(adv);

                return (
                  <tr key={adv.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3.5 px-4 text-center text-slate-500 font-bold">{idx + 1}</td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900">
                        <AccountName id={adv.id} name={adv.name} pages={pages} />
                      </div>
                      {adv.official_url && (
                        <a
                          href={adv.official_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-700 hover:underline inline-block mt-0.5"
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
                    <td className="py-3.5 px-4 text-center text-xs capitalize text-slate-600">
                      {adv.platform}
                    </td>
                    <td className="py-3.5 px-4 text-center text-xs text-slate-600 tabular-nums">
                      {new Intl.NumberFormat('es-AR').format(adv.ad_count)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="font-bold text-slate-900 text-base tabular-nums">{formatMoney(mid)}</div>
                      <div className="text-xs text-slate-500 whitespace-nowrap">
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
        {moreUnverified && <div className="p-3 border-t border-slate-100">{moreUnverified}</div>}
      </section>

      {/* Los más nombrados fuera del catálogo */}
      <section id="nombrados" className="scroll-mt-20 bg-white border border-slate-200 rounded p-4 sm:p-6 space-y-4">
        <div className="border-b border-slate-200 pb-3 sm:pb-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
              Los más nombrados fuera del catálogo
            </h2>
            <span className="text-xs text-slate-500">
              Top 15 figuras y organismos detectados
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-3xl leading-relaxed">
            Dirigentes y organismos que aparecen en los avisos analizados y todavía no tienen ficha propia. Se muestra la postura que predomina.
          </p>
        </div>

        {emergingTargets.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-xs">
            No se registran menciones a actores emergentes en este corte.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleTargets.map((target, idx) => {
              const spend =
                currency === 'usd'
                  ? target.estimated_spend_usd
                  : target.estimated_spend_ars ?? target.estimated_spend_usd * 1200;

              const stanceBadge =
                target.dominant_stance === 'for' ? (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold bg-emerald-50 text-[#059669] border border-emerald-200 whitespace-nowrap">
                    A favor
                  </span>
                ) : target.dominant_stance === 'against' ? (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold bg-red-50 text-[#DC2626] border border-red-200 whitespace-nowrap">
                    En contra
                  </span>
                ) : (
                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-semibold bg-slate-100 text-[#64748B] border border-slate-200 whitespace-nowrap">
                    Neutral
                  </span>
                );

              return (
                <div
                  key={target.name}
                  className={`bg-slate-50/60 border border-slate-200 p-3 sm:p-3.5 rounded-sm flex flex-col justify-between space-y-2`}
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs text-slate-500 font-bold">#{idx + 1}</span>
                      <span className="font-bold text-sm text-slate-900 flex-1" title={target.name}>
                        {target.name}
                      </span>
                      {stanceBadge}
                    </div>
                    <div className="flex items-baseline justify-between text-xs pt-1">
                      <span className="text-slate-500">Inversión estimada:</span>
                      <b className="text-slate-900 tabular-nums">{formatMoney(spend)}</b>
                    </div>
                    <div className="flex items-baseline justify-between text-xs">
                      <span className="text-slate-500">Avisos detectados:</span>
                      <span className="text-slate-700 tabular-nums">
                        {new Intl.NumberFormat('es-AR').format(target.ads_count)}
                      </span>
                    </div>
                  </div>

                  {target.top_advertisers && target.top_advertisers.length > 0 && (
                    <div className="pt-2 border-t border-slate-200/60 text-xs text-slate-500">
                      <span className="text-slate-500 block text-xs">Pagado por:</span>
                      <span className="text-slate-700 font-medium block" title={target.top_advertisers.join(', ')}>
                        {target.top_advertisers.join(' · ')}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
            {moreTargets && <div className="sm:col-span-2 lg:col-span-3">{moreTargets}</div>}
          </div>
        )}
      </section>

      {/* Encuestas que se difunden con avisos pagos */}
      <section id="encuestas" className="scroll-mt-20 bg-white border border-slate-200 rounded p-4 sm:p-6 space-y-4">
        <div className="border-b border-slate-200 pb-3 sm:pb-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
              Encuestas que se difunden con avisos pagos
            </h2>
            <span className="text-xs text-slate-500">
              Top 10 firmas de opinión pública
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-3xl leading-relaxed">
            Páginas y consultoras que pagan avisos para conseguir respuestas a encuestas políticas o de opinión.
          </p>
        </div>

        {paidPollsters.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-xs">
            No se registran anunciantes de sondeos en este corte.
          </div>
        ) : (
          <>
          <ul className="md:hidden divide-y divide-slate-100">
            {paidPollsters.map((pollster) => (
              <li key={pollster.advertiser_id} className="py-3 text-xs text-slate-600">
                <div className="flex items-baseline justify-between gap-3 text-sm font-bold text-slate-900">
                  <span className="min-w-0"><AccountName id={pollster.advertiser_id} name={pollster.name} pages={pages} /></span>
                  <span className="whitespace-nowrap">{formatMoney(currency === 'usd' ? pollster.total_spend_usd : pollster.total_spend_ars ?? pollster.total_spend_usd * 1200)}</span>
                </div>
                <p className="mt-1">{pollster.ads_count.toLocaleString('es-AR')} avisos en <span className="capitalize">{pollster.platform}</span></p>
                <p className="mt-1 italic">&ldquo;{pollster.sample_quote}&rdquo;</p>
                <a href={pollster.official_library_url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block py-1 text-blue-700 hover:underline">
                  Ver registro &rarr;
                </a>
              </li>
            ))}
          </ul>
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-slate-200 text-xs text-slate-500 bg-slate-50">
                  <th className="py-3 px-3 w-10 text-center">#</th>
                  <th className="py-3 px-3">Cuenta</th>
                  <th className="py-3 px-3 text-center">Plataforma</th>
                  <th className="py-3 px-3 text-center">Avisos</th>
                  <th className="py-3 px-3 text-right">Inversión</th>
                  <th className="py-3 px-3">Texto de ejemplo</th>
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
                      <td className="py-3 px-3 text-center text-slate-500 font-bold">{idx + 1}</td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-slate-900">
                          <AccountName id={pollster.advertiser_id} name={pollster.name} pages={pages} />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-center text-xs capitalize text-slate-600">
                        {pollster.platform}
                      </td>
                      <td className="py-3 px-3 text-center text-xs text-slate-600 tabular-nums">
                        {new Intl.NumberFormat('es-AR').format(pollster.ads_count)}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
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
                          className="text-xs text-blue-700 hover:underline inline-flex items-center gap-1"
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
          </>
        )}
      </section>
    </div>
  );
};

export default ClustersDashboard;
