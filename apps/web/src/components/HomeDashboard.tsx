import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useStore } from '@nanostores/react';
import * as echarts from 'echarts';
import { $currency, $window } from '../stores/filterStore';
import type { OverviewData, TopAdvertiser, TopAttacked } from '@gastos/shared';

interface Props {
  initialData: OverviewData;
}

type TabType = 'political' | 'media' | 'state_org' | 'unverified';

interface MonthlyDataPoint {
  month: string;
  official_usd: number;
  official_ars: number;
  unverified_usd: number;
  unverified_ars: number;
}

export interface OpacityForceItem {
  force_id: string;
  force_name: string;
  official_spend_usd: number;
  official_spend_ars?: number;
  classified_official_spend_usd?: number;
  classified_official_spend_ars?: number;
  unverified_spend_usd: number;
  unverified_spend_ars?: number;
  third_party_for_usd: number;
  third_party_for_ars?: number;
  third_party_against_usd: number;
  third_party_against_ars?: number;
  total_spend_usd: number;
  total_spend_ars?: number;
  opacity_pct: number;
  support_opacity_pct?: number;
}

const ELECTORAL_MILESTONES = [
  { month: '2025-04', label: '13 Abr · Elección Santa Fe', short: 'Sta. Fe', level: 1 },
  { month: '2025-05', label: '18 May · Legislativas CABA', short: 'CABA', level: 2 },
  { month: '2025-08', label: '31 Ago · Gobernador Corrientes', short: 'Ctes.', level: 1 },
  { month: '2025-09', label: '7 Sep · Legislativas PBA', short: 'PBA', level: 2 },
  { month: '2025-10', label: '26 Oct · Legislativas Nacionales', short: 'Nacionales', level: 1 },
];

export const HomeDashboard: React.FC<Props> = ({ initialData }) => {
  const currency = useStore($currency, { ssr: 'initial' });
  const activeWindow = useStore($window, { ssr: 'initial' });
  const [activeTab, setActiveTab] = useState<TabType>('political');
  const [isMobile, setIsMobile] = useState<boolean>(false);

  const topChartRef = useRef<HTMLDivElement>(null);
  const topChartInstance = useRef<echarts.ECharts | null>(null);

  const monthlyChartRef = useRef<HTMLDivElement>(null);
  const monthlyChartInstance = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    const checkMobile = () => {
      setIsMobile(window.innerWidth < 640);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  // Seleccionar dataset según la ventana temporal
  const currentDataset = useMemo(() => {
    if (initialData.by_window && initialData.by_window[activeWindow]) {
      return initialData.by_window[activeWindow]!;
    }
    return {
      stats: initialData.windows[activeWindow] ?? initialData.windows.all,
      top_advertisers: initialData.top_advertisers,
      top_attacked: initialData.top_attacked,
    };
  }, [initialData, activeWindow]);

  const stats = currentDataset.stats;

  const currentTabList: TopAdvertiser[] = useMemo(() => {
    return currentDataset.top_advertisers[activeTab] || [];
  }, [currentDataset, activeTab]);

  const topAttacked: TopAttacked[] = useMemo(() => {
    return currentDataset.top_attacked || [];
  }, [currentDataset]);

  const topFavored: TopAttacked[] = useMemo(() => {
    const rawFavored =
      (currentDataset as any).top_favored ||
      (initialData as any).top_favored ||
      [];
    return rawFavored;
  }, [currentDataset, initialData]);

  const monthlySeries: MonthlyDataPoint[] = useMemo(() => {
    const raw: MonthlyDataPoint[] = (initialData as any).monthly_series || [];
    return raw.filter((d) => d.month >= '2025-01');
  }, [initialData]);

  const opacityByForce: OpacityForceItem[] = useMemo(() => {
    return (
      (currentDataset as any).opacity_by_force ||
      (initialData as any).opacity_by_force ||
      []
    );
  }, [currentDataset, initialData]);

  const coverageNote = useMemo(() => {
    const c = (initialData as any).classification_coverage?.[activeWindow] as
      | { classified_ads: number; classified_usd: number; meta_usd: number; total_usd: number }
      | undefined;
    if (!c || c.total_usd <= 0) return null;
    const pct = (part: number, whole: number) =>
      whole > 0 ? (part / whole).toLocaleString('es-AR', { style: 'percent', maximumFractionDigits: 0 }) : '0%';
    return `Cobertura: ${c.classified_ads.toLocaleString('es-AR')} avisos con postura analizada, que reúnen el ${pct(c.classified_usd, c.meta_usd)} del gasto en Meta y el ${pct(c.classified_usd, c.total_usd)} del total del período. Google no informa el texto de los avisos, por lo que no se analiza su postura.`;
  }, [initialData, activeWindow]);

  const platformStart = ((initialData as any).platform_start ?? {}) as { google?: string; meta?: string };

  // Formateadores monetarios
  const formatMoney = (val: number) => {
    if (currency === 'usd') {
      return `USD ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(val))}`;
    }
    return `ARS ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(val))}`;
  };

  const formatShort = (val: number) => {
    if (currency === 'usd') {
      if (val >= 1_000_000) return `USD ${(val / 1_000_000).toFixed(1)}M`;
      if (val >= 1_000) return `USD ${(val / 1_000).toFixed(0)}k`;
      return `USD ${Math.round(val)}`;
    }
    if (val >= 1_000_000_000) return `ARS ${(val / 1_000_000_000).toFixed(1)}B`;
    if (val >= 1_000_000) return `ARS ${(val / 1_000_000).toFixed(1)}M`;
    return `ARS ${Math.round(val)}`;
  };

  // 1. Renderizar Gráfico de Evolución Mensual Apilada con Hitos Electorales
  useEffect(() => {
    if (!monthlyChartRef.current) return;

    if (!monthlyChartInstance.current) {
      monthlyChartInstance.current = echarts.init(monthlyChartRef.current);
    }

    const months = monthlySeries.map((d) => d.month);
    const officialVals = monthlySeries.map((d) => (currency === 'usd' ? d.official_usd : d.official_ars));
    const unverifiedVals = monthlySeries.map((d) => (currency === 'usd' ? d.unverified_usd : d.unverified_ars));

    // Marcas de hitos electorales presentes en el rango visible con escalonamiento de altura
    const milestoneMarks = ELECTORAL_MILESTONES.filter((m) => months.includes(m.month)).map((m) => ({
      xAxis: m.month,
      label: {
        formatter: isMobile ? m.short : m.label,
        position: 'insideEndTop',
        distance: m.level === 2 ? (isMobile ? 28 : 36) : (isMobile ? 6 : 8),
        fontSize: isMobile ? 9 : 11,
        fontWeight: '600',
        color: '#475569',
        backgroundColor: '#FFFFFF',
        borderColor: '#CBD5E1',
        borderWidth: 1,
        padding: [3, 6],
        borderRadius: 3,
      },
    }));

    const option: echarts.EChartsOption = {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: any) => {
          if (!Array.isArray(params) || params.length === 0) return '';
          const monthKey = params[0].axisValue;
          const milestone = ELECTORAL_MILESTONES.find((m) => m.month === monthKey);

          let html = `<div style="font-family: inherit; font-size: 12px; line-height: 1.5; padding: 4px;">`;
          html += `<div style="font-weight: 700; color: #0F172A; margin-bottom: 4px;">Período: ${monthKey}</div>`;
          if (milestone) {
            html += `<div style="color: #64748B; font-weight: 600; margin-bottom: 6px;">Hito: ${milestone.label}</div>`;
          }
          for (const p of params) {
            html += `<div style="display: flex; justify-content: space-between; gap: 12px; color: #334155;">
              <span><span style="color:${p.color};">●</span> ${p.seriesName}:</span>
              <b>${formatMoney(p.value)}</b>
            </div>`;
          }
          html += `</div>`;
          return html;
        },
      },
      legend: {
        data: ['Gasto Oficial Verificado', 'Pauta Sin Verificar'],
        top: 0,
        right: '4%',
        textStyle: { color: '#334155', fontSize: 12, fontWeight: 'bold' },
      },
      grid: {
        left: isMobile ? '2%' : '4%',
        right: isMobile ? '2%' : '4%',
        bottom: isMobile ? '12%' : '8%',
        top: isMobile ? '24%' : '16%',
        containLabel: true,
      },
      xAxis: {
        type: 'category',
        data: months,
        axisLine: { lineStyle: { color: '#CBD5E1' } },
        axisLabel: {
          color: '#64748B',
          fontSize: 11,
          fontFamily: 'monospace',
          rotate: isMobile ? 45 : 0,
        },
      },
      yAxis: {
        type: 'value',
        min: 0,
        axisLine: { show: true, lineStyle: { color: '#CBD5E1' } },
        splitLine: { lineStyle: { color: '#F1F5F9' } },
        axisLabel: {
          color: '#64748B',
          fontSize: 11,
          fontFamily: 'monospace',
          formatter: (v: number) => formatShort(v),
        },
      },
      series: [
        {
          name: 'Gasto Oficial Verificado',
          type: 'bar',
          stack: 'total',
          data: officialVals,
          barMaxWidth: isMobile ? 18 : 32,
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
                  data: milestoneMarks as any,
                },
              }
            : {}),
        },
        {
          name: 'Pauta Sin Verificar',
          type: 'bar',
          stack: 'total',
          data: unverifiedVals,
          barMaxWidth: isMobile ? 18 : 32,
          itemStyle: { color: '#D97706', borderRadius: 0 },
        },
      ],
    };

    monthlyChartInstance.current.setOption(option);

    const handleResize = () => {
      monthlyChartInstance.current?.resize();
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [monthlySeries, currency, isMobile]);

  // 2. Renderizar Gráfico Horizontal Top 10 (Color Institucional #0F172A)
  useEffect(() => {
    if (!topChartRef.current) return;

    if (!topChartInstance.current) {
      topChartInstance.current = echarts.init(topChartRef.current);
    }

    const items = [...currentTabList].slice(0, 10).reverse();
    const categories = items.map((item) =>
      item.name.length > 34 ? `${item.name.slice(0, 32)}...` : item.name
    );
    const values = items.map((item) =>
      currency === 'usd' ? item.spend_usd_midpoint : item.spend_ars_midpoint
    );

    const option: echarts.EChartsOption = {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (params: any) => {
          const p = Array.isArray(params) ? params[0] : params;
          const idx = items.length - 1 - p.dataIndex;
          const targetItem = currentTabList[idx];
          if (!targetItem) return '';

          const mid = currency === 'usd' ? targetItem.spend_usd_midpoint : targetItem.spend_ars_midpoint;
          const min = currency === 'usd' ? targetItem.spend_usd_min : targetItem.spend_ars_min;
          const max = currency === 'usd' ? targetItem.spend_usd_max : targetItem.spend_ars_max;

          return `
            <div style="font-family: inherit; font-size: 12px; line-height: 1.5; padding: 4px;">
              <div style="font-weight: 700; color: #0F172A; margin-bottom: 4px;">${targetItem.name}</div>
              <div style="color: #475569;">Estimado medio: <b>${formatMoney(mid)}</b></div>
              <div style="color: #64748B; font-size: 11px;">Rango oficial: ${formatMoney(min)} – ${formatMoney(max)}</div>
              <div style="color: #94A3B8; font-size: 11px; margin-top: 2px;">${new Intl.NumberFormat('es-AR').format(targetItem.ad_count)} anuncios registrados</div>
            </div>
          `;
        },
      },
      grid: {
        left: isMobile ? '2%' : '4%',
        right: '4%',
        bottom: '3%',
        top: isMobile ? '4%' : '3%',
        containLabel: !isMobile,
      },
      xAxis: {
        type: 'value',
        min: 0,
        axisLine: { show: true, lineStyle: { color: '#E2E8F0' } },
        splitLine: { lineStyle: { color: '#F1F5F9' } },
        axisLabel: {
          color: '#64748B',
          fontSize: 11,
          fontFamily: 'monospace',
          formatter: (v: number) => formatShort(v),
        },
      },
      yAxis: {
        type: 'category',
        data: categories,
        show: !isMobile,
        axisLine: { lineStyle: { color: '#E2E8F0' } },
        axisTick: { show: false },
        axisLabel: {
          color: '#0F172A',
          fontSize: 12,
          fontWeight: 500,
          width: 240,
          overflow: 'truncate',
        },
      },
      series: [
        {
          type: 'bar',
          data: values,
          barMaxWidth: isMobile ? 18 : 24,
          itemStyle: {
            color: '#0F172A', // Color institucional neutro único
            borderRadius: 0,
          },
          emphasis: {
            itemStyle: {
              color: '#334155',
            },
          },
          label: isMobile
            ? {
                show: true,
                position: 'insideBottomLeft',
                offset: [0, -14],
                formatter: (p: any) => {
                  const idx = items.length - 1 - p.dataIndex;
                  return items[idx]?.name || '';
                },
                color: '#0F172A',
                fontSize: 11,
                fontWeight: 'bold',
              }
            : { show: false },
        },
      ],
    };

    topChartInstance.current.setOption(option);

    const handleResize = () => {
      topChartInstance.current?.resize();
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [currentTabList, currency, isMobile]);

  // Cálculos de KPIs
  const totalMid = currency === 'usd' ? stats.spend_usd_midpoint : stats.spend_ars_midpoint;
  const totalMin = currency === 'usd' ? stats.spend_usd_min : stats.spend_ars_min;
  const totalMax = currency === 'usd' ? stats.spend_usd_max : stats.spend_ars_max;

  const unverifiedMid = currency === 'usd' ? stats.unverified_spend_usd_midpoint : stats.unverified_spend_ars_midpoint;
  const unverifiedPct = totalMid > 0 ? Math.min(100, Math.round((unverifiedMid / totalMid) * 100)) : 0;
  const verifiedPct = Math.max(0, 100 - unverifiedPct);

  // Máximos para barras proporcionales en rankings Datawrapper
  const maxAttackedMid = useMemo(() => {
    if (topAttacked.length === 0) return 1;
    return Math.max(
      ...topAttacked.map((i) => (currency === 'usd' ? i.spend_usd_midpoint : i.spend_ars_midpoint)),
      1
    );
  }, [topAttacked, currency]);

  const maxFavoredMid = useMemo(() => {
    if (topFavored.length === 0) return 1;
    return Math.max(
      ...topFavored.map((i) => (currency === 'usd' ? i.spend_usd_midpoint : i.spend_ars_midpoint)),
      1
    );
  }, [topFavored, currency]);

  return (
    <div className="space-y-12 sm:space-y-16">
      {/* 1. Franja de KPIs Unificada estilo Financial Times */}
      <section>
        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 border-y border-slate-200 py-6 bg-white">
          {/* KPI 1: Gasto Total */}
          <div className="px-4 sm:px-6 py-4 md:py-2">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Gasto Total Estimado
            </h3>
            <p className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              {formatMoney(totalMid)}
            </p>
            <p className="text-xs text-slate-500 mt-2 font-mono whitespace-nowrap">
              Rango oficial: {formatMoney(totalMin)} – {formatMoney(totalMax)}
            </p>
          </div>

          {/* KPI 2: Anuncios Auditados */}
          <div className="px-4 sm:px-6 py-4 md:py-2">
            <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
              Anuncios Auditados
            </h3>
            <p className="text-3xl sm:text-4xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              {new Intl.NumberFormat('es-AR').format(stats.total_creatives)}
            </p>
            <p className="text-xs text-slate-500 mt-2 font-mono">
              Sobre {new Intl.NumberFormat('es-AR').format(stats.total_ads)} anuncios reportados en plataformas
            </p>
          </div>

          {/* KPI 3: Pauta Sin Verificar */}
          <div className="px-4 sm:px-6 py-4 md:py-2">
            <div className="flex items-center justify-between mb-1">
              <h3 className="text-xs font-semibold text-amber-700 uppercase tracking-wider">
                Pauta Sin Verificar
              </h3>
              <span className="text-xs text-amber-700 font-bold font-mono">{unverifiedPct}% del total</span>
            </div>
            <p className="text-3xl sm:text-4xl font-extrabold text-amber-700 tracking-tight tabular-nums">
              {formatMoney(unverifiedMid)}
            </p>
            <p className="text-xs text-slate-500 mt-2 font-mono">
              Cuentas sin partido oficial registrado
            </p>
          </div>
        </div>

        {/* Barra segmentada horizontal estilo OpenSecrets */}
        <div className="mt-4">
          <div className="h-2.5 rounded-sm overflow-hidden flex bg-slate-100">
            <div
              className="bg-slate-800 transition-all duration-300"
              style={{ width: `${verifiedPct}%` }}
              title={`Gasto Oficial Verificado: ${verifiedPct}%`}
            />
            <div
              className="bg-amber-600 transition-all duration-300"
              style={{ width: `${unverifiedPct}%` }}
              title={`Pauta Sin Verificar: ${unverifiedPct}%`}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between text-xs text-slate-500 mt-2 font-medium">
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-slate-800 inline-block" />
              Gasto Oficial Verificado: <b className="text-slate-800">{verifiedPct}%</b>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 inline-block" />
              Pauta Sin Verificar: <b className="text-amber-700">{unverifiedPct}%</b>
            </span>
          </div>
        </div>
      </section>

      {/* 2. Gráfico de Evolución Mensual Apilada con Hitos Electorales */}
      <section className="bg-white border border-slate-200 rounded p-4 sm:p-6">
        <div className="border-b border-slate-100 pb-4 mb-4 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              Evolución Mensual de Inversión y Calendario Electoral
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Inversión acumulada mensual oficial verificada vs. pauta sin afiliación, con los comicios clave de 2025.
            </p>
            {platformStart.google && platformStart.meta && (
              <p className="text-xs text-slate-500 mt-1">
                La base tiene cobertura regular de Google desde {platformStart.google.split('-').reverse().join('/')} y de Meta desde {platformStart.meta.split('-').reverse().join('/')}. Los meses anteriores no incluyen el gasto en Meta y no son comparables con los posteriores.
              </p>
            )}
          </div>
          <span className="text-xs font-mono text-slate-400">
            Líneas verticales: Hitos electorales
          </span>
        </div>

        <div ref={monthlyChartRef} style={{ width: '100%', height: '340px' }} />
      </section>

      {/* 3. Top 10 con Pestañas y ECharts (Color Institucional #0F172A) */}
      <section className="bg-white border border-slate-200 rounded overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                Top 10 Inversión en Publicidad Digital
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {activeTab === 'political' && 'Espacios y candidatos consolidados por fuerza política.'}
                {activeTab === 'media' && 'Medios periodísticos y editoriales con cobertura patrocinada.'}
                {activeTab === 'state_org' && 'Organismos públicos nacionales, provinciales y municipales.'}
                {activeTab === 'unverified' && 'Páginas y agencias de terceros sin afiliación partidaria oficial.'}
              </p>
            </div>

            {/* Selector de Pestañas con scroll horizontal táctil */}
            <div
              className="inline-flex rounded border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold overflow-x-auto max-w-full"
              role="tablist"
            >
              {(
                [
                  { id: 'political', label: 'Espacios y Candidatos' },
                  { id: 'media', label: 'Medios' },
                  { id: 'state_org', label: 'Estado' },
                  { id: 'unverified', label: 'Agencias y Sin Verificar' },
                ] as Array<{ id: TabType; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded transition-all whitespace-nowrap cursor-pointer ${
                    activeTab === tab.id ? 'bg-white text-slate-900 shadow-xs font-bold' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ECharts Chart Container */}
        <div className="p-4 sm:p-6 border-b border-slate-100 bg-[#FCFCFD]">
          <div ref={topChartRef} style={{ width: '100%', height: '360px' }} />
        </div>

        {/* Tabla Detallada */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600 uppercase tracking-wider font-mono">
              <tr>
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4">Anunciante / Espacio</th>
                <th className="py-3 px-4 text-center">Anuncios</th>
                <th className="py-3 px-4 text-right">Inversión Estimada</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {currentTabList.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-500 text-sm">
                    No se registraron anunciantes en este período.
                  </td>
                </tr>
              ) : (
                currentTabList.map((item, idx) => {
                  const mid = currency === 'usd' ? item.spend_usd_midpoint : item.spend_ars_midpoint;
                  const min = currency === 'usd' ? item.spend_usd_min : item.spend_ars_min;
                  const max = currency === 'usd' ? item.spend_usd_max : item.spend_ars_max;

                  const isLinkableEntity =
                    item.entity_id && (activeTab === 'political' || activeTab === 'state_org' || activeTab === 'media');

                  return (
                    <tr key={item.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 text-center font-mono text-slate-400 font-bold">{idx + 1}</td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          {isLinkableEntity ? (
                            <a
                              href={`/entidad/${item.entity_id}`}
                              className="font-bold text-slate-900 hover:underline flex items-center gap-1"
                            >
                              {item.name}
                              <span className="text-slate-400 text-xs font-normal">→</span>
                            </a>
                          ) : (
                            <span className="font-semibold text-slate-900">{item.name}</span>
                          )}
                          {item.official_url && (
                            <a
                              href={item.official_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-slate-100 text-slate-600 hover:bg-slate-200 border border-slate-200"
                              title="Ver en centro de transparencia oficial"
                            >
                              Oficial
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-center text-slate-600 font-mono text-xs tabular-nums">
                        {new Intl.NumberFormat('es-AR').format(item.ad_count)}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="font-bold text-slate-900 text-base font-mono tabular-nums">{formatMoney(mid)}</div>
                        <div className="text-xs text-slate-500 font-mono whitespace-nowrap">
                          Rango oficial: {formatMoney(min)} – {formatMoney(max)}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Índice de Opacidad por Espacio Político */}
      <section className="bg-white border border-slate-200 rounded p-4 sm:p-6">
        <div className="border-b border-slate-200 pb-4 mb-4">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Índice de Opacidad por Espacio Político
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
            Calculado sobre la base de anuncios clasificados y auditados: proporción del gasto de apoyo proveniente de terceros sin verificar sobre el total de apoyo auditado (oficial directo clasificado + terceros a favor). La pauta en contra de terceros se reporta por separado sin sumarse a la opacidad de apoyo.
          </p>
          {coverageNote && <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">{coverageNote}</p>}
        </div>

        {opacityByForce.length === 0 ? (
          <div className="py-8 text-center text-slate-500 text-sm">
            No se registran datos suficientes para calcular el índice de opacidad en este período.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {opacityByForce.map((force) => {
              const officialSpend =
                currency === 'usd'
                  ? force.official_spend_usd
                  : force.official_spend_ars ?? force.official_spend_usd * 1200;
              const thirdPartyFor =
                currency === 'usd'
                  ? force.third_party_for_usd
                  : force.third_party_for_ars ?? force.third_party_for_usd * 1200;
              const thirdPartyAgainst =
                currency === 'usd'
                  ? force.third_party_against_usd
                  : force.third_party_against_ars ?? force.third_party_against_usd * 1200;
              const totalSpend = officialSpend + thirdPartyFor + thirdPartyAgainst;

              const officialPct = totalSpend > 0 ? (officialSpend / totalSpend) * 100 : 0;
              const forPct = totalSpend > 0 ? (thirdPartyFor / totalSpend) * 100 : 0;
              const againstPct = totalSpend > 0 ? (thirdPartyAgainst / totalSpend) * 100 : 0;

              return (
                <div key={force.force_id} className="py-4 space-y-2.5">
                  {/* Cabecera: Nombre + Badge opacidad + Inversión total */}
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <a
                        href={`/entidad/${force.force_id}`}
                        className="font-bold text-base text-slate-900 hover:text-blue-700 hover:underline truncate"
                      >
                        {force.force_name}
                      </a>
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap tabular-nums flex-shrink-0">
                        {Math.round(force.opacity_pct)}% opacidad de apoyo
                      </span>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <span className="font-mono text-xs text-slate-400 mr-2">Inversión total:</span>
                      <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                        {formatMoney(totalSpend)}
                      </span>
                    </div>
                  </div>

                  {/* Barra horizontal apilada estilo OpenSecrets con segmento rojo de terceros en contra */}
                  <div className="h-3 rounded-sm overflow-hidden flex bg-slate-100">
                    <div
                      className="bg-[#1E293B] transition-all duration-300"
                      style={{ width: `${officialPct}%` }}
                      title={`Oficial directo: ${Math.round(officialPct)}% (${formatMoney(officialSpend)})`}
                    />
                    <div
                      className="bg-[#059669] transition-all duration-300"
                      style={{ width: `${forPct}%` }}
                      title={`Terceros a favor: ${Math.round(forPct)}% (${formatMoney(thirdPartyFor)})`}
                    />
                    <div
                      className="bg-[#DC2626] transition-all duration-300"
                      style={{ width: `${againstPct}%` }}
                      title={`Terceros en contra: ${Math.round(againstPct)}% (${formatMoney(thirdPartyAgainst)})`}
                    />
                  </div>

                  {/* Desglose de cifras con números tabulares */}
                  <div className="flex flex-wrap items-center justify-between text-xs text-slate-600 gap-x-4 gap-y-1 font-mono">
                    <div className="flex items-center gap-1.5 whitespace-nowrap">
                      <span className="w-2.5 h-2.5 rounded-xs bg-[#1E293B] inline-block flex-shrink-0" />
                      <span>Oficial directo:</span>
                      <b className="text-slate-900 tabular-nums">{formatMoney(officialSpend)}</b>
                      <span className="text-slate-400 font-normal">({Math.round(officialPct)}%)</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className="w-2.5 h-2.5 rounded-xs bg-[#059669] inline-block flex-shrink-0" />
                        <span>Terceros a favor:</span>
                        <b className="text-emerald-700 tabular-nums">{formatMoney(thirdPartyFor)}</b>
                        <span className="text-slate-400 font-normal">({Math.round(forPct)}%)</span>
                      </div>
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className="w-2.5 h-2.5 rounded-xs bg-[#DC2626] inline-block flex-shrink-0" />
                        <span>Terceros en contra:</span>
                        <b className="text-red-700 tabular-nums">{formatMoney(thirdPartyAgainst)}</b>
                        <span className="text-slate-400 font-normal">({Math.round(againstPct)}%)</span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Rankings tipo Datawrapper: "Quién recibió más pauta en contra" y "A favor" */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        {/* Columna A: Pauta en Contra */}
        <div className="bg-white border border-slate-200 rounded p-4 sm:p-6">
          <div className="border-b border-slate-200 pb-3 mb-4">
            <div className="flex items-center gap-2">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-red-600" />
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                Quién recibió más pauta en contra
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Figuras y espacios con mayor volumen de avisos de terceros clasificados en oposición o crítica. No incluye la pauta de su propio espacio político.
            </p>
            {coverageNote && <p className="text-xs text-slate-500 mt-1">{coverageNote}</p>}
          </div>

          {topAttacked.length === 0 ? (
            <div className="py-8 text-center text-slate-500 text-sm">
              No se registraron anuncios de ataque clasificados en esta ventana de tiempo.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {topAttacked.map((item, idx) => {
                const mid = currency === 'usd' ? item.spend_usd_midpoint : item.spend_ars_midpoint;
                const min = currency === 'usd' ? item.spend_usd_min : item.spend_ars_min;
                const max = currency === 'usd' ? item.spend_usd_max : item.spend_ars_max;
                const widthPct = Math.min(100, Math.max(4, Math.round((mid / maxAttackedMid) * 100)));

                return (
                  <div key={item.entity_id} className="relative py-3 px-2 flex items-center justify-between gap-3 overflow-hidden">
                    {/* Barra horizontal tenue Datawrapper */}
                    <div
                      className="absolute inset-y-0 left-0 bg-red-50/70 -z-0 pointer-events-none rounded-xs"
                      style={{ width: `${widthPct}%` }}
                    />

                    <div className="relative z-10 flex items-baseline gap-2.5 min-w-0">
                      <span className="font-mono text-xs font-bold text-red-700 w-5 flex-shrink-0">
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <a
                          href={`/entidad/${item.entity_id}`}
                          className="font-bold text-slate-900 hover:text-red-700 hover:underline text-sm truncate block"
                        >
                          {item.name}
                        </a>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {item.ad_count} {item.ad_count === 1 ? 'anuncio en contra' : 'anuncios en contra'}
                        </p>
                      </div>
                    </div>

                    <div className="relative z-10 text-right flex-shrink-0">
                      <div className="font-bold text-red-700 font-mono text-sm tabular-nums">
                        {formatMoney(mid)}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono whitespace-nowrap">
                        Rango: {formatMoney(min)} – {formatMoney(max)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Columna B: Pauta A Favor */}
        <div className="bg-white border border-slate-200 rounded p-4 sm:p-6">
          <div className="border-b border-slate-200 pb-3 mb-4">
            <div className="flex items-center gap-2">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-emerald-600" />
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
                Quién recibió más pauta a favor
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Figuras y espacios con mayor volumen de avisos de apoyo financiados por cuentas de terceros. No incluye la pauta de la propia entidad ni la de su espacio político.
            </p>
            {coverageNote && <p className="text-xs text-slate-500 mt-1">{coverageNote}</p>}
          </div>

          {topFavored.length === 0 ? (
            <div className="py-8 text-center text-slate-500 text-sm">
              No se registraron anuncios de apoyo clasificados en esta ventana de tiempo.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {topFavored.map((item, idx) => {
                const mid = currency === 'usd' ? item.spend_usd_midpoint : item.spend_ars_midpoint;
                const min = currency === 'usd' ? item.spend_usd_min : item.spend_ars_min;
                const max = currency === 'usd' ? item.spend_usd_max : item.spend_ars_max;
                const widthPct = Math.min(100, Math.max(4, Math.round((mid / maxFavoredMid) * 100)));

                return (
                  <div key={item.entity_id} className="relative py-3 px-2 flex items-center justify-between gap-3 overflow-hidden">
                    {/* Barra horizontal tenue Datawrapper */}
                    <div
                      className="absolute inset-y-0 left-0 bg-emerald-50/70 -z-0 pointer-events-none rounded-xs"
                      style={{ width: `${widthPct}%` }}
                    />

                    <div className="relative z-10 flex items-baseline gap-2.5 min-w-0">
                      <span className="font-mono text-xs font-bold text-emerald-700 w-5 flex-shrink-0">
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <a
                          href={`/entidad/${item.entity_id}`}
                          className="font-bold text-slate-900 hover:text-emerald-700 hover:underline text-sm truncate block"
                        >
                          {item.name}
                        </a>
                        <p className="text-[11px] text-slate-500 font-mono">
                          {item.ad_count} {item.ad_count === 1 ? 'anuncio a favor' : 'anuncios a favor'}
                        </p>
                      </div>
                    </div>

                    <div className="relative z-10 text-right flex-shrink-0">
                      <div className="font-bold text-emerald-700 font-mono text-sm tabular-nums">
                        {formatMoney(mid)}
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono whitespace-nowrap">
                        Rango: {formatMoney(min)} – {formatMoney(max)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};

export default HomeDashboard;
