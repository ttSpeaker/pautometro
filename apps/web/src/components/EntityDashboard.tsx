import React, { useEffect, useRef, useMemo, useState } from 'react';
import { useStore } from '@nanostores/react';
import * as echarts from 'echarts';
import { $currency, $window } from '../stores/filterStore';
import type { AdSnapshot, EntityDetailData } from '@gastos/shared';
import { ExportButton, type ExportRow } from './ExportButton';

interface Props {
  entity: EntityDetailData;
}

const TYPE_TRANSLATIONS: Record<string, string> = {
  party: 'Partido político',
  coalition: 'Coalición electoral',
  person: 'Figura política',
  state_org: 'Organismo estatal',
  government: 'Gobierno / Organismo estatal',
  media: 'Medio de comunicación',
  agency: 'Agencia / Tercero',
  organization: 'Fundación / Organización civil',
};

const ELECTORAL_MILESTONES = [
  { date: '2025-04-13', label: '13 Abr · Santa Fe', short: 'Sta. Fe' },
  { date: '2025-05-18', label: '18 May · CABA', short: 'CABA' },
  { date: '2025-08-31', label: '31 Ago · Corrientes', short: 'Ctes.' },
  { date: '2025-09-07', label: '7 Sep · PBA', short: 'PBA' },
  { date: '2025-10-26', label: '26 Oct · Nac.', short: 'Nacionales' },
];

function getEntitySubtitle(entity: EntityDetailData): string {
  const typeLabel = TYPE_TRANSLATIONS[entity.type] ?? entity.type;
  if (entity.type === 'state_org' || entity.type === 'government') {
    const jur = entity.id.replace('gobierno-', '').toUpperCase();
    const jurName =
      jur === 'CABA'
        ? 'CABA'
        : jur === 'PBA'
        ? 'PBA'
        : jur === 'NACIONAL'
        ? 'Nacional'
        : entity.name.replace(/^Gobierno (de la Provincia )?(de )?/i, '');
    return `${typeLabel} · Jurisdicción ${jurName}`;
  }
  if (entity.parent_entity_name) {
    return `${typeLabel} · ${entity.parent_entity_name}`;
  }
  return typeLabel;
}

function cleanQuote(text: string | null | undefined): string {
  if (!text) return 'Contenido gráfico o audiovisual sin texto extenso.';
  let cleaned = text.trim();
  while (
    (cleaned.startsWith('""') && cleaned.endsWith('""')) ||
    (cleaned.startsWith('"') && cleaned.endsWith('"'))
  ) {
    if (cleaned.startsWith('""') && cleaned.endsWith('""')) {
      cleaned = cleaned.slice(2, -2).trim();
    } else if (cleaned.startsWith('"') && cleaned.endsWith('"')) {
      cleaned = cleaned.slice(1, -1).trim();
    } else {
      break;
    }
  }
  return `"${cleaned}"`;
}

/**
 * Enlace público al anuncio. Los snapshot_url de Meta pueden incluir el access_token de la API,
 * que no debe quedar en los archivos descargados.
 */
function getPublicAdUrl(ad: AdSnapshot): string {
  if (ad.platform === 'meta') {
    return `https://www.facebook.com/ads/library/?id=${ad.id.replace(/^meta:/, '')}`;
  }
  return ad.snapshot_url;
}

export const EntityDashboard: React.FC<Props> = ({ entity }) => {
  const currency = useStore($currency, { ssr: 'initial' });
  const activeWindow = useStore($window, { ssr: 'initial' });
  const [isMobile, setIsMobile] = useState<boolean>(false);

  const weeklyChartRef = useRef<HTMLDivElement>(null);
  const platformChartRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 640);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  const formatMoney = (val: number) => {
    if (currency === 'usd') {
      return `USD ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(val))}`;
    }
    return `ARS ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(val))}`;
  };

  const defaultKpis = {
    own_official_spend: {
      ars_min: entity.total_spend_ars_midpoint,
      ars_max: entity.total_spend_ars_midpoint,
      ars_midpoint: entity.total_spend_ars_midpoint,
      usd_min: entity.total_spend_usd_midpoint,
      usd_max: entity.total_spend_usd_midpoint,
      usd_midpoint: entity.total_spend_usd_midpoint,
    },
    third_party_for: { ars_min: 0, ars_max: 0, ars_midpoint: 0, usd_min: 0, usd_max: 0, usd_midpoint: 0 },
    third_party_against: { ars_min: 0, ars_max: 0, ars_midpoint: 0, usd_min: 0, usd_max: 0, usd_midpoint: 0 },
    third_party_neutral: { ars_min: 0, ars_max: 0, ars_midpoint: 0, usd_min: 0, usd_max: 0, usd_midpoint: 0 },
  };

  const currentWindowData = useMemo(() => {
    if (entity.by_window && entity.by_window[activeWindow]) {
      return entity.by_window[activeWindow]!;
    }
    return {
      kpis: entity.kpis ?? defaultKpis,
      top_ads: entity.top_ads,
    };
  }, [entity, activeWindow]);

  const kpis = currentWindowData.kpis;
  const currentTopAds = currentWindowData.top_ads;

  const getExportRows = (): ExportRow[] =>
    currentTopAds.map((ad: AdSnapshot & { advertiser_name?: string; is_official?: boolean }) => ({
      anuncio_id: ad.id,
      entidad_id: entity.id,
      entidad: entity.name,
      ventana: activeWindow,
      plataforma: ad.platform,
      anunciante: ad.advertiser_name,
      cuenta_oficial: ad.is_official,
      postura: ad.stance,
      categoria: ad.category,
      formato: ad.format,
      gasto_usd_min: ad.spend_usd_min,
      gasto_usd_max: ad.spend_usd_max,
      gasto_usd_punto_medio: ad.spend_usd_midpoint,
      gasto_ars_min: ad.spend_ars_min,
      gasto_ars_max: ad.spend_ars_max,
      gasto_ars_punto_medio: ad.spend_ars_midpoint,
      cita_evidencia: ad.evidence_quote,
      modelo: ad.model_version,
      url_biblioteca_oficial: getPublicAdUrl(ad),
    }));

  // 1. Weekly Evolution Chart with Electoral Milestones
  useEffect(() => {
    if (!weeklyChartRef.current) return;
    const chart = echarts.init(weeklyChartRef.current);

    const weeks = entity.weekly_series.map((w) => w.week_start);
    const ownData = entity.weekly_series.map((w) =>
      currency === 'usd' ? w.own_spend_usd : w.own_spend_ars
    );
    const forData = entity.weekly_series.map((w) =>
      currency === 'usd' ? w.third_party_for_usd : w.third_party_for_ars
    );
    const againstData = entity.weekly_series.map((w) =>
      currency === 'usd' ? w.third_party_against_usd : w.third_party_against_ars
    );

    const neutralData = entity.weekly_series.map((w) =>
      currency === 'usd' ? w.third_party_neutral_usd : w.third_party_neutral_ars
    );

    // Mapear hitos a la semana más cercana existente
    const milestoneMarks: any[] = [];
    if (weeks.length > 0) {
      for (const ms of ELECTORAL_MILESTONES) {
        // Encontrar semana que contiene la fecha o más cercana
        const matchWeek = weeks.find((w) => w <= ms.date && ms.date <= w + '-99') ||
          weeks.find((w) => w.slice(0, 7) === ms.date.slice(0, 7));
        if (matchWeek) {
          milestoneMarks.push({
            xAxis: matchWeek,
            label: {
              formatter: isMobile ? ms.short : ms.label,
              position: 'insideEndTop',
              distance: 6,
              fontSize: isMobile ? 9 : 10,
              fontWeight: '600',
              color: '#475569',
              backgroundColor: '#FFFFFF',
              borderColor: '#CBD5E1',
              borderWidth: 1,
              padding: [2, 5],
              borderRadius: 3,
            },
          });
        }
      }
    }

    const option: echarts.EChartsOption = {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: any) => {
          if (!Array.isArray(params)) return '';
          let s = `<div style="font-size:12px; font-family:inherit; padding:2px;"><b>Semana ${params[0]?.axisValue}</b><br/>`;
          for (const p of params) {
            s += `<span style="color:${p.color}; font-size:11px;">●</span> ${p.seriesName}: <b>${formatMoney(p.value)}</b><br/>`;
          }
          s += '</div>';
          return s;
        },
      },
      legend: {
        top: 0,
        textStyle: { color: '#334155', fontSize: 12, fontWeight: 'bold' },
      },
      grid: {
        left: isMobile ? '2%' : '3%',
        right: isMobile ? '2%' : '4%',
        bottom: '8%',
        top: isMobile ? '22%' : '16%',
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: weeks.length > 0 ? weeks : ['Sin datos'],
        axisLine: { lineStyle: { color: '#CBD5E1' } },
        axisLabel: { color: '#64748B', fontSize: 11, rotate: isMobile ? 45 : 30 },
      },
      yAxis: {
        type: 'value',
        min: 0,
        splitLine: { lineStyle: { color: '#F1F5F9' } },
        axisLabel: {
          color: '#64748B',
          fontSize: 11,
          fontFamily: 'monospace',
          formatter: (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(0)}k` : `${v}`),
        },
      },
      series: [
        {
          name: 'Gasto Propio Oficial',
          type: 'bar',
          stack: 'total',
          data: ownData.length > 0 ? ownData : [0],
          itemStyle: { color: '#1E293B', borderRadius: 0 },
          ...(milestoneMarks.length > 0
            ? {
                markLine: {
                  symbol: ['none', 'none'],
                  silent: true,
                  lineStyle: {
                    type: 'dashed' as const,
                    color: '#64748B',
                    width: 1,
                  },
                  data: milestoneMarks,
                },
              }
            : {}),
        },
        {
          name: 'Terceros (A favor)',
          type: 'bar',
          stack: 'total',
          data: forData.length > 0 ? forData : [0],
          itemStyle: { color: '#059669', borderRadius: 0 },
        },
        {
          name: 'Terceros (En contra)',
          type: 'bar',
          stack: 'total',
          data: againstData.length > 0 ? againstData : [0],
          itemStyle: { color: '#DC2626', borderRadius: 0 },
        },
        {
          name: 'Terceros (Neutral)',
          type: 'bar',
          stack: 'total',
          data: neutralData.length > 0 ? neutralData : [0],
          itemStyle: { color: '#94A3B8', borderRadius: 0 },
        },
      ],
    };

    chart.setOption(option);
    const handleResize = () => chart.resize();
    window.addEventListener('resize', handleResize);

    const resizeObserver = new ResizeObserver(() => {
      chart.resize();
    });
    if (weeklyChartRef.current) {
      resizeObserver.observe(weeklyChartRef.current);
    }

    const t = setTimeout(() => chart.resize(), 50);

    return () => {
      clearTimeout(t);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      chart.dispose();
    };
  }, [entity, currency, isMobile]);

  // 2. Platforms Breakdown Chart (Meta #2563EB vs Google #7C3AED)
  useEffect(() => {
    if (!platformChartRef.current) return;
    const chart = echarts.init(platformChartRef.current);

    const fxRate =
      kpis.own_official_spend.ars_midpoint > 0
        ? kpis.own_official_spend.usd_midpoint / kpis.own_official_spend.ars_midpoint
        : kpis.third_party_against.ars_midpoint > 0
        ? kpis.third_party_against.usd_midpoint / kpis.third_party_against.ars_midpoint
        : kpis.third_party_for.ars_midpoint > 0
        ? kpis.third_party_for.usd_midpoint / kpis.third_party_for.ars_midpoint
        : 1 / 1200;

    const rawMeta = entity.distribution.platforms.meta;
    const rawGoogle = entity.distribution.platforms.google;
    const metaVal = currency === 'usd' ? Math.round(rawMeta * fxRate) : rawMeta;
    const googleVal = currency === 'usd' ? Math.round(rawGoogle * fxRate) : rawGoogle;
    const total = metaVal + googleVal;

    const pieData =
      total > 0
        ? [
            { value: metaVal, name: 'Meta Ads', itemStyle: { color: '#2563EB' } },
            { value: googleVal, name: 'Google Ads', itemStyle: { color: '#7C3AED' } },
          ]
        : [{ value: 1, name: 'Sin registros', itemStyle: { color: '#E2E8F0' } }];

    const option: echarts.EChartsOption = {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        formatter: (params: any) => {
          if (params.name === 'Sin registros') {
            return '<div style="font-size:12px; font-family:inherit; padding:2px;">Sin pauta registrada en plataformas</div>';
          }
          return `<div style="font-size:12px; font-family:inherit;"><b>${params.name}</b><br/>${formatMoney(params.value)} (${params.percent}%)</div>`;
        },
      },
      legend: {
        bottom: '0%',
        left: 'center',
        textStyle: { color: '#334155', fontSize: 12 },
      },
      series: [
        {
          name: 'Plataforma',
          type: 'pie',
          radius: ['45%', '70%'],
          center: ['50%', '42%'],
          avoidLabelOverlap: false,
          label: { show: false },
          emphasis: {
            label: { show: total > 0, fontSize: 12, fontWeight: 'bold' },
          },
          data: pieData,
        },
      ],
    };

    chart.setOption(option, true);
    const handleResize = () => chart.resize();
    window.addEventListener('resize', handleResize);

    const resizeObserver = new ResizeObserver(() => {
      chart.resize();
    });
    if (platformChartRef.current) {
      resizeObserver.observe(platformChartRef.current);
    }

    const t = setTimeout(() => chart.resize(), 50);

    return () => {
      clearTimeout(t);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      chart.dispose();
    };
  }, [entity, currency, kpis]);

  const ownMid = currency === 'usd' ? kpis.own_official_spend.usd_midpoint : kpis.own_official_spend.ars_midpoint;
  const ownMin = currency === 'usd' ? kpis.own_official_spend.usd_min : kpis.own_official_spend.ars_min;
  const ownMax = currency === 'usd' ? kpis.own_official_spend.usd_max : kpis.own_official_spend.ars_max;

  const forMid = currency === 'usd' ? kpis.third_party_for.usd_midpoint : kpis.third_party_for.ars_midpoint;
  const forMin = currency === 'usd' ? kpis.third_party_for.usd_min : kpis.third_party_for.ars_min;
  const forMax = currency === 'usd' ? kpis.third_party_for.usd_max : kpis.third_party_for.ars_max;

  const againstMid = currency === 'usd' ? kpis.third_party_against.usd_midpoint : kpis.third_party_against.ars_midpoint;
  const againstMin = currency === 'usd' ? kpis.third_party_against.usd_min : kpis.third_party_against.ars_min;
  const againstMax = currency === 'usd' ? kpis.third_party_against.usd_max : kpis.third_party_against.ars_max;

  const neutralMid = currency === 'usd' ? kpis.third_party_neutral.usd_midpoint : kpis.third_party_neutral.ars_midpoint;
  const neutralMin = currency === 'usd' ? kpis.third_party_neutral.usd_min : kpis.third_party_neutral.ars_min;
  const neutralMax = currency === 'usd' ? kpis.third_party_neutral.usd_max : kpis.third_party_neutral.ars_max;

  return (
    <div>
      {/* Header Info: Subtítulo editorial limpio sin badge monospace */}
      <header className="mb-8">
        <a href="/" className="text-xs text-slate-500 hover:text-slate-900 mb-3 inline-block font-mono">
          &larr; Volver a la portada general
        </a>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900">
          {entity.name}
        </h1>
        <p className="text-sm font-medium text-slate-600 mt-1.5">
          {getEntitySubtitle(entity)}
        </p>
        {entity.evidence_url && (
          <a href={entity.evidence_url} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-blue-700 hover:underline mt-2 inline-block">
            Fuente que vincula sus cuentas con la entidad &rarr;
          </a>
        )}

        {/* Banner de espacio padre */}
        {entity.parent_entity_id && (
          <div className="mt-4 p-3 bg-slate-50 border border-slate-200 rounded text-sm text-slate-800 flex items-center justify-between">
            <span>
              Esta figura o subsede integra el espacio político <b>{entity.parent_entity_name ?? entity.parent_entity_id}</b>.
            </span>
            <a
              href={`/entidad/${entity.parent_entity_id}`}
              className="text-xs font-bold text-blue-700 hover:underline whitespace-nowrap ml-4"
            >
              Ver espacio consolidado &rarr;
            </a>
          </div>
        )}
      </header>

      {/* Franja de 4 KPIs estilo Financial Times (divide-x, border-y) */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 border-y border-slate-200 py-6 mb-12 bg-white">
        <div className="px-4 sm:px-6 py-4 md:py-2">
          <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
            Gasto Propio Oficial
          </h3>
          <p className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight tabular-nums">
            {formatMoney(ownMid)}
          </p>
          <p className="text-xs text-slate-500 mt-2 font-mono">
            Rango oficial: {formatMoney(ownMin)} – {formatMoney(ownMax)}
          </p>
        </div>

        <div className="px-4 sm:px-6 py-4 md:py-2">
          <h3 className="text-xs font-semibold text-emerald-700 uppercase tracking-wider mb-1">
            Terceros (A Favor)
          </h3>
          <p className="text-2xl sm:text-3xl font-extrabold text-emerald-600 tracking-tight tabular-nums">
            {formatMoney(forMid)}
          </p>
          <p className="text-xs text-slate-500 mt-2 font-mono">
            Rango oficial: {formatMoney(forMin)} – {formatMoney(forMax)}
          </p>
        </div>

        <div className="px-4 sm:px-6 py-4 md:py-2">
          <h3 className="text-xs font-semibold text-red-700 uppercase tracking-wider mb-1">
            Terceros (En Contra)
          </h3>
          <p className="text-2xl sm:text-3xl font-extrabold text-red-600 tracking-tight tabular-nums">
            {formatMoney(againstMid)}
          </p>
          <p className="text-xs text-slate-500 mt-2 font-mono">
            Rango oficial: {formatMoney(againstMin)} – {formatMoney(againstMax)}
          </p>
        </div>

        <div className="px-4 sm:px-6 py-4 md:py-2">
          <h3 className="text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
            Terceros (Neutral)
          </h3>
          <p className="text-2xl sm:text-3xl font-extrabold text-slate-700 tracking-tight tabular-nums">
            {formatMoney(neutralMid)}
          </p>
          <p className="text-xs text-slate-500 mt-2 font-mono">
            Rango oficial: {formatMoney(neutralMin)} – {formatMoney(neutralMax)}
          </p>
        </div>
      </section>

      {entity.campaign_accounts.length > 0 && (
        <section className="bg-white border border-slate-200 rounded p-4 sm:p-6 mb-12">
          <h2 className="text-lg font-bold text-slate-900">Otras cuentas que pautaron para su campaña</h2>
          <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
            No son cuentas oficiales y no se suman al gasto propio. El monto es el total histórico de cada cuenta: la fuente prueba que pautó para este espacio, no que todos sus avisos hayan sido para él.
          </p>
          <ul className="divide-y divide-slate-100 mt-3">
            {entity.campaign_accounts.map((account) => {
              const [min, mid, max] =
                currency === 'usd'
                  ? [account.spend.usd_min, account.spend.usd_midpoint, account.spend.usd_max]
                  : [account.spend.ars_min, account.spend.ars_midpoint, account.spend.ars_max];
              return (
                <li key={account.official_url} className="py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="min-w-0">
                    <a href={account.official_url} target="_blank" rel="noopener noreferrer" className="font-bold text-sm text-slate-900 hover:underline">
                      {account.name}
                    </a>
                    <span className="text-xs text-slate-500 font-mono ml-2">
                      {account.platform === 'meta' ? 'Meta Ads' : 'Google Ads'} · {account.ad_count.toLocaleString('es-AR')} avisos
                    </span>
                    <p className="text-xs text-slate-600 mt-1 max-w-2xl">
                      {account.evidence_note}{' '}
                      <a href={account.evidence_url} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline whitespace-nowrap">
                        Ver fuente
                      </a>
                    </p>
                  </div>
                  <div className="sm:text-right flex-shrink-0">
                    <div className="font-bold text-sm text-slate-900 font-mono tabular-nums">{formatMoney(mid)}</div>
                    <div className="text-xs text-slate-500 font-mono">Rango oficial: {formatMoney(min)} – {formatMoney(max)}</div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Gráficos: Evolución Semanal con Hitos y Distribución por Plataforma */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-16">
        <div className="lg:col-span-2 bg-white p-4 sm:p-6 border border-slate-200 rounded">
          <div className="border-b border-slate-100 pb-3 mb-4 flex flex-col sm:flex-row sm:items-baseline justify-between gap-1">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Evolución de Gasto Semanal</h2>
              <p className="text-xs text-slate-500">Inversión consolidada propia vs terceros a favor, en contra y neutral.</p>
            </div>
            <span className="text-xs font-mono text-slate-400">Líneas: Hitos 2025</span>
          </div>
          <div ref={weeklyChartRef} style={{ width: '100%', height: '320px' }} />
        </div>

        <div className="bg-white p-4 sm:p-6 border border-slate-200 rounded">
          <div className="border-b border-slate-100 pb-3 mb-4">
            <h2 className="text-lg font-bold text-slate-900">Distribución por Plataforma</h2>
            <p className="text-xs text-slate-500">Meta Ads (#2563EB) vs Google Ads (#7C3AED).</p>
          </div>
          <div ref={platformChartRef} style={{ width: '100%', height: '320px' }} />
        </div>
      </section>

      {/* Archivo Documental de Anuncios estilo ProPublica */}
      <section className="bg-white border border-slate-200 rounded p-4 sm:p-6 mb-16">
        <div className="border-b border-slate-200 pb-4 mb-6 flex flex-col sm:flex-row items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-900">Archivo Documental de Anuncios Monitoreados</h2>
            <p className="text-xs text-slate-500 mt-1">
              Registro auditable de anuncios analizados con cita textual de evidencia y acceso directo a la biblioteca oficial.
            </p>
          </div>
          <ExportButton
            dataset={`anuncios-${entity.id}`}
            getRows={getExportRows}
            disabled={currentTopAds.length === 0}
          />
        </div>

        {currentTopAds.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-sm bg-slate-50 rounded border border-slate-200">
            No se registran anuncios específicos clasificados para esta entidad en la ventana seleccionada.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {currentTopAds.map((ad) => {
              const mid = currency === 'usd' ? ad.spend_usd_midpoint : ad.spend_ars_midpoint;
              const min = currency === 'usd' ? ad.spend_usd_min : ad.spend_ars_min;
              const max = currency === 'usd' ? ad.spend_usd_max : ad.spend_ars_max;

              const borderClass =
                ad.stance === 'for'
                  ? 'border-l-[3px] border-emerald-600'
                  : ad.stance === 'against'
                  ? 'border-l-[3px] border-red-600'
                  : 'border-l-[3px] border-slate-400';

              const stanceLabel =
                ad.stance === 'for'
                  ? 'A favor'
                  : ad.stance === 'against'
                  ? 'En contra'
                  : 'Neutral / Cobertura';

              const stanceTextColor =
                ad.stance === 'for'
                  ? 'text-emerald-700'
                  : ad.stance === 'against'
                  ? 'text-red-700'
                  : 'text-slate-600';

              const advertiserName =
                (ad as any).advertiser_name ||
                (ad.stance === 'for' ? entity.name : 'Anunciante de terceros');
              const isOfficial = (ad as any).is_official ?? (ad.stance === 'for');

              return (
                <article key={ad.id} className={`py-4 pl-4 pr-2 ${borderClass} transition-colors hover:bg-slate-50/50`}>
                  {/* Línea superior: Anunciante + Oficial/Sin verificar + Plataforma + Monto */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-slate-900 text-sm">
                        {advertiserName}
                      </span>
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                          isOfficial
                            ? 'bg-slate-100 text-slate-700 border-slate-300'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {isOfficial ? 'Oficial' : 'Sin verificar'}
                      </span>
                      <span className="text-xs font-mono text-slate-500">
                        {ad.platform === 'meta' ? 'Meta Ads' : 'Google Ads'}
                      </span>
                      <span className={`text-xs font-semibold ${stanceTextColor}`}>
                        · {stanceLabel}
                      </span>
                    </div>

                    <div className="text-right">
                      <span className="font-bold text-slate-900 font-mono text-sm tabular-nums">
                        {formatMoney(mid)}
                      </span>
                      <span className="text-xs text-slate-500 font-mono whitespace-nowrap ml-2">
                        (Rango: {formatMoney(min)} – {formatMoney(max)})
                      </span>
                    </div>
                  </div>

                  {/* Cuerpo: Cita textual limpia */}
                  <blockquote className="text-sm text-slate-800 my-2 leading-relaxed pl-2 border-l-2 border-slate-200 italic">
                    {cleanQuote(ad.evidence_quote)}
                  </blockquote>

                  {/* Enlace directo a la biblioteca oficial */}
                  <div className="pt-2">
                    <a
                      href={ad.snapshot_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-medium text-blue-700 hover:text-blue-900 hover:underline inline-flex items-center gap-1"
                    >
                      Ver en biblioteca oficial &rarr;
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Botón de reporte de error */}
      <div className="text-center">
        <a
          href={`https://github.com/ttSpeaker/pautometro/issues/new?title=Reporte%20de%20clasificaci%C3%B3n:%20${encodeURIComponent(
            entity.name
          )}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center px-4 py-2 border border-slate-300 shadow-xs text-xs font-medium rounded text-slate-700 bg-white hover:bg-slate-50"
        >
          ¿Detectaste un error en esta clasificación? Reportalo en GitHub
        </a>
      </div>
    </div>
  );
};

export default EntityDashboard;
