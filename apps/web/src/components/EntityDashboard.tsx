import React, { useEffect, useRef, useMemo } from 'react';
import { useStore } from '@nanostores/react';
import * as echarts from 'echarts';
import { $currency, $window } from '../stores/filterStore';
import type { EntityDetailData } from '@gastos/shared';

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
};

export const EntityDashboard: React.FC<Props> = ({ entity }) => {
  const currency = useStore($currency);
  const activeWindow = useStore($window);
  const weeklyChartRef = useRef<HTMLDivElement>(null);
  const platformChartRef = useRef<HTMLDivElement>(null);

  const formatMoney = (val: number) => {
    if (currency === 'usd') {
      return `USD ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(val))}`;
    }
    return `ARS ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(val))}`;
  };

  const defaultKpis = {
    own_official_spend: {
      ars_min: Math.round(entity.total_spend_ars_midpoint * 0.9),
      ars_max: Math.round(entity.total_spend_ars_midpoint * 1.1),
      ars_midpoint: entity.total_spend_ars_midpoint,
      usd_min: Math.round(entity.total_spend_usd_midpoint * 0.9),
      usd_max: Math.round(entity.total_spend_usd_midpoint * 1.1),
      usd_midpoint: entity.total_spend_usd_midpoint,
    },
    third_party_for: { ars_min: 0, ars_max: 0, ars_midpoint: 0, usd_min: 0, usd_max: 0, usd_midpoint: 0 },
    third_party_against: { ars_min: 0, ars_max: 0, ars_midpoint: 0, usd_min: 0, usd_max: 0, usd_midpoint: 0 },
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

  // 1. Weekly Evolution Chart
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
        textStyle: { color: '#4B5563', fontSize: 12 },
      },
      grid: {
        left: '3%',
        right: '4%',
        bottom: '8%',
        top: '16%',
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: weeks.length > 0 ? weeks : ['Sin datos'],
        axisLine: { lineStyle: { color: '#E5E7EB' } },
        axisLabel: { color: '#6B7280', fontSize: 11, rotate: 30 },
      },
      yAxis: {
        type: 'value',
        min: 0,
        splitLine: { lineStyle: { color: '#F3F4F6' } },
        axisLabel: {
          color: '#6B7280',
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
          itemStyle: { color: '#111827' },
        },
        {
          name: 'Terceros (A favor)',
          type: 'bar',
          stack: 'total',
          data: forData.length > 0 ? forData : [0],
          itemStyle: { color: '#059669' },
        },
        {
          name: 'Terceros (En contra)',
          type: 'bar',
          stack: 'total',
          data: againstData.length > 0 ? againstData : [0],
          itemStyle: { color: '#DC2626' },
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
  }, [entity, currency]);

  // 2. Platforms Breakdown Chart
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
            { value: metaVal, name: 'Meta Ads', itemStyle: { color: '#0064e0' } },
            { value: googleVal, name: 'Google Ads', itemStyle: { color: '#ea4335' } },
          ]
        : [{ value: 1, name: 'Sin registros', itemStyle: { color: '#E5E7EB' } }];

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
        textStyle: { color: '#4B5563', fontSize: 12 },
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

  const typeLabel = TYPE_TRANSLATIONS[entity.type] ?? entity.type;

  return (
    <div>
      {/* Header Info */}
      <header className="mb-8">
        <a href="/" className="text-xs text-gray-500 hover:text-gray-900 mb-3 inline-block font-mono">
          &larr; Volver a la portada general
        </a>
        <div className="flex flex-wrap items-baseline gap-3 mb-2">
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-gray-900">
            {entity.name}
          </h1>
          <span className="text-xs font-semibold px-2.5 py-0.5 rounded bg-gray-100 text-gray-700 border border-gray-200 uppercase tracking-wider font-mono">
            {typeLabel}
          </span>
        </div>

        {/* Banner de espacio padre */}
        {entity.parent_entity_id && (
          <div className="mt-4 p-3 bg-blue-50/60 border border-blue-200 rounded text-sm text-blue-900 flex items-center justify-between">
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

      {/* 3 KPIs Completos */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-12">
        <div className="bg-white p-6 border border-gray-200 rounded shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Gasto Propio Oficial</h3>
            <span className="text-xs text-gray-400 font-mono">[{currency.toUpperCase()}]</span>
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-[#111827] tracking-tight">{formatMoney(ownMid)}</p>
          <p className="text-xs text-gray-500 mt-2 font-mono">
            Rango oficial: {formatMoney(ownMin)} – {formatMoney(ownMax)}
          </p>
        </div>

        <div className="bg-white p-6 border border-gray-200 rounded shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-xs font-semibold text-emerald-700 uppercase tracking-wider">Terceros (A Favor)</h3>
            <span className="text-xs text-emerald-700 font-mono font-bold">Apoyo externo</span>
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-emerald-600 tracking-tight">{formatMoney(forMid)}</p>
          <p className="text-xs text-gray-500 mt-2 font-mono">
            Rango oficial: {formatMoney(forMin)} – {formatMoney(forMax)}
          </p>
        </div>

        <div className="bg-white p-6 border border-gray-200 rounded shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-xs font-semibold text-red-700 uppercase tracking-wider">Terceros (En Contra)</h3>
            <span className="text-xs text-red-700 font-mono font-bold">Pauta negativa</span>
          </div>
          <p className="text-2xl sm:text-3xl font-extrabold text-red-600 tracking-tight">{formatMoney(againstMid)}</p>
          <p className="text-xs text-gray-500 mt-2 font-mono">
            Rango oficial: {formatMoney(againstMin)} – {formatMoney(againstMax)}
          </p>
        </div>
      </section>

      {/* Gráficos: Evolución Semanal y Plataformas */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-16">
        <div className="lg:col-span-2 bg-white p-6 border border-gray-200 rounded shadow-sm">
          <h2 className="text-lg font-bold text-gray-900 mb-1">Evolución de Gasto Semanal</h2>
          <p className="text-xs text-gray-500 mb-4">Inversión consolidada propia vs terceros a favor y en contra.</p>
          <div ref={weeklyChartRef} style={{ width: '100%', height: '320px' }} />
        </div>

        <div className="bg-white p-6 border border-gray-200 rounded shadow-sm">
          <h2 className="text-lg font-bold text-gray-900 mb-1">Distribución por Plataforma</h2>
          <p className="text-xs text-gray-500 mb-4">Meta Ads vs Google Ads.</p>
          <div ref={platformChartRef} style={{ width: '100%', height: '320px' }} />
        </div>
      </section>

      {/* Lista de Últimos Anuncios Clasificados */}
      <section className="bg-white border border-gray-200 rounded shadow-sm p-6 mb-16">
        <div className="border-b border-gray-200 pb-4 mb-6">
          <h2 className="text-xl font-bold text-gray-900">Últimos Anuncios Monitoreados y Clasificados</h2>
          <p className="text-xs text-gray-500 mt-1">
            Muestra de creatividades analizadas por IA con cita textual de evidencia y vínculo al repositorio oficial.
          </p>
        </div>

        {currentTopAds.length === 0 ? (
          <div className="py-8 text-center text-gray-500 text-sm bg-gray-50 rounded border border-gray-100">
            No se registran anuncios específicos clasificados para esta entidad en la ventana seleccionada.
          </div>
        ) : (
          <div className="space-y-4">
            {currentTopAds.map((ad) => {
              const mid = currency === 'usd' ? ad.spend_usd_midpoint : ad.spend_ars_midpoint;
              const min = currency === 'usd' ? ad.spend_usd_min : ad.spend_ars_min;
              const max = currency === 'usd' ? ad.spend_usd_max : ad.spend_ars_max;

              const stanceBadge =
                ad.stance === 'for'
                  ? { label: 'A favor', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' }
                  : ad.stance === 'against'
                  ? { label: 'En contra', color: 'bg-red-50 text-red-800 border-red-200' }
                  : { label: 'Neutral / Cobertura', color: 'bg-gray-100 text-gray-800 border-gray-200' };

              return (
                <div key={ad.id} className="p-4 border border-gray-200 rounded hover:border-gray-300 transition-colors bg-[#FCFCFD]">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-2">
                      <span className={`text-xs font-bold px-2 py-0.5 rounded border ${stanceBadge.color}`}>
                        {stanceBadge.label}
                      </span>
                      <span className="text-xs font-mono uppercase text-gray-500">
                        [{ad.platform} · {ad.format ?? 'AD'}]
                      </span>
                    </div>

                    <div className="text-right">
                      <span className="font-bold text-gray-900 font-mono text-sm">{formatMoney(mid)}</span>
                      <span className="text-xs text-gray-400 font-mono ml-2">
                        (Rango: {formatMoney(min)} – {formatMoney(max)})
                      </span>
                    </div>
                  </div>

                  <p className="text-sm text-gray-800 italic bg-white p-3 rounded border border-gray-100 mb-3">
                    "{ad.evidence_quote || 'Contenido gráfico o audiovisual sin texto extenso.'}"
                  </p>

                  <div className="flex flex-wrap items-center justify-between text-xs text-gray-500 pt-2 border-t border-gray-100 font-mono">
                    <span>Modelo IA: {ad.model_version ?? 'google/gemini-2.5-flash-lite'}</span>
                    <a
                      href={ad.snapshot_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-blue-600 hover:text-blue-800 hover:underline flex items-center gap-1 font-sans"
                    >
                      Ver anuncio oficial en {ad.platform === 'meta' ? 'Meta Ad Library' : 'Google Transparency'} &rarr;
                    </a>
                  </div>
                </div>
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
          className="inline-flex items-center px-4 py-2 border border-gray-300 shadow-sm text-xs font-medium rounded text-gray-700 bg-white hover:bg-gray-50"
        >
          ¿Detectaste un error en esta clasificación? Reportalo en GitHub
        </a>
      </div>
    </div>
  );
};
