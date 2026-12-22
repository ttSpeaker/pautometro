import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useStore } from '@nanostores/react';
import * as echarts from 'echarts';
import { $currency, $window } from '../stores/filterStore';
import type { OverviewData, TopAdvertiser, TopAttacked } from '@gastos/shared';

interface Props {
  initialData: OverviewData;
}

type TabType = 'political' | 'media' | 'state_org' | 'unverified';

export const HomeDashboard: React.FC<Props> = ({ initialData }) => {
  const currency = useStore($currency);
  const activeWindow = useStore($window);
  const [activeTab, setActiveTab] = useState<TabType>('political');

  const chartRef = useRef<HTMLDivElement>(null);
  const chartInstance = useRef<echarts.ECharts | null>(null);

  // Select dataset based on activeWindow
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

  // Formatters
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

  // Render Horizontal Bar Chart in ECharts
  useEffect(() => {
    if (!chartRef.current) return;

    if (!chartInstance.current) {
      chartInstance.current = echarts.init(chartRef.current);
    }

    const items = [...currentTabList].slice(0, 10).reverse();
    // Ampliado a 34 caracteres para evitar truncamientos ambiguos como 'Gobierno de la Provinc...'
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
              <div style="font-weight: 700; color: #111827; margin-bottom: 4px;">${targetItem.name}</div>
              <div style="color: #4B5563;">Estimado medio: <b>${formatMoney(mid)}</b></div>
              <div style="color: #6B7280; font-size: 11px;">Rango oficial: ${formatMoney(min)} – ${formatMoney(max)}</div>
              <div style="color: #9CA3AF; font-size: 11px; margin-top: 2px;">${new Intl.NumberFormat('es-AR').format(targetItem.ad_count)} anuncios registrados</div>
            </div>
          `;
        },
      },
      grid: {
        left: '4%',
        right: '5%',
        bottom: '3%',
        top: '3%',
        containLabel: true,
      },
      xAxis: {
        type: 'value',
        min: 0,
        axisLine: { show: true, lineStyle: { color: '#E5E7EB' } },
        splitLine: { lineStyle: { color: '#F3F4F6' } },
        axisLabel: {
          color: '#6B7280',
          fontSize: 11,
          fontFamily: 'monospace',
          formatter: (v: number) => formatShort(v),
        },
      },
      yAxis: {
        type: 'category',
        data: categories,
        axisLine: { lineStyle: { color: '#E5E7EB' } },
        axisTick: { show: false },
        axisLabel: {
          color: '#111827',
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
          barMaxWidth: 24,
          itemStyle: {
            color: activeTab === 'political' ? '#111827' : activeTab === 'media' ? '#D97706' : activeTab === 'state_org' ? '#059669' : '#DC2626',
            borderRadius: 0,
          },
        },
      ],
    };

    chartInstance.current.setOption(option);

    const handleResize = () => {
      chartInstance.current?.resize();
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
    };
  }, [currentTabList, currency, activeTab]);

  const totalMid = currency === 'usd' ? stats.spend_usd_midpoint : stats.spend_ars_midpoint;
  const totalMin = currency === 'usd' ? stats.spend_usd_min : stats.spend_ars_min;
  const totalMax = currency === 'usd' ? stats.spend_usd_max : stats.spend_ars_max;

  const unverifiedMid = currency === 'usd' ? stats.unverified_spend_usd_midpoint : stats.unverified_spend_ars_midpoint;
  const unverifiedPct = totalMid > 0 ? Math.round((unverifiedMid / totalMid) * 100) : 0;

  return (
    <div>
      {/* 1. Global KPIs */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-12">
        <div className="bg-white p-6 border border-gray-200 rounded shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Gasto Total Estimado</h3>
            <span className="text-xs text-gray-400 font-mono">[{currency.toUpperCase()}]</span>
          </div>
          <p className="text-3xl font-extrabold text-[#111827] tracking-tight">{formatMoney(totalMid)}</p>
          <p className="text-xs text-gray-500 mt-2 font-mono">
            Rango oficial: {formatMoney(totalMin)} – {formatMoney(totalMax)}
          </p>
        </div>

        <div className="bg-white p-6 border border-gray-200 rounded shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Creatividades Auditadas</h3>
            <span className="text-xs text-gray-400 font-mono">[Meta + Google]</span>
          </div>
          <p className="text-3xl font-extrabold text-[#111827] tracking-tight">
            {new Intl.NumberFormat('es-AR').format(stats.total_creatives)}
          </p>
          <p className="text-xs text-gray-500 mt-2 font-mono">
            Sobre {new Intl.NumberFormat('es-AR').format(stats.total_ads)} anuncios reportados en plataformas
          </p>
        </div>

        <div className="bg-white p-6 border border-gray-200 rounded shadow-sm">
          <div className="flex items-center justify-between mb-1">
            <h3 className="text-xs font-semibold text-amber-700 uppercase tracking-wider">Pauta Sin Verificar</h3>
            <span className="text-xs text-amber-700 font-bold font-mono">{unverifiedPct}% del total</span>
          </div>
          <p className="text-3xl font-extrabold text-amber-600 tracking-tight">{formatMoney(unverifiedMid)}</p>
          <p className="text-xs text-gray-500 mt-2 font-mono">
            Cuentas sin partido oficial registrado
          </p>
        </div>
      </section>

      {/* 2. Top 10 con Pestañas y ECharts */}
      <section className="bg-white border border-gray-200 rounded shadow-sm mb-16 overflow-hidden">
        <div className="p-6 border-b border-gray-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-gray-900">
                Top 10 Inversión en Publicidad Digital
              </h2>
              <p className="text-xs text-gray-500 mt-1">
                {activeTab === 'political' && 'Espacios y candidatos consolidados por fuerza política.'}
                {activeTab === 'media' && 'Medios periodísticos y editoriales con cobertura patrocinada.'}
                {activeTab === 'state_org' && 'Organismos públicos nacionales, provinciales y municipales.'}
                {activeTab === 'unverified' && 'Páginas y agencias de terceros sin afiliación partidaria oficial.'}
              </p>
            </div>

            {/* Selector de Pestañas */}
            <div className="inline-flex rounded border border-gray-200 bg-gray-100 p-0.5 text-xs font-semibold" role="tablist">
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
                  className={`px-3 py-1.5 rounded transition-all whitespace-nowrap ${
                    activeTab === tab.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* ECharts Chart Container */}
        <div className="p-6 border-b border-gray-100 bg-[#FCFCFD]">
          <div ref={chartRef} style={{ width: '100%', height: '360px' }} />
        </div>

        {/* Detailed Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-500 uppercase tracking-wider font-mono">
              <tr>
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4">Anunciante / Espacio</th>
                <th className="py-3 px-4 text-center">Anuncios</th>
                <th className="py-3 px-4 text-right">Inversión Estimada</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {currentTabList.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-gray-500 text-sm">
                    No se registraron anunciantes en este período.
                  </td>
                </tr>
              ) : (
                currentTabList.map((item, idx) => {
                  const mid = currency === 'usd' ? item.spend_usd_midpoint : item.spend_ars_midpoint;
                  const min = currency === 'usd' ? item.spend_usd_min : item.spend_ars_min;
                  const max = currency === 'usd' ? item.spend_usd_max : item.spend_ars_max;

                  const isLinkableEntity = item.entity_id && (activeTab === 'political' || activeTab === 'state_org' || activeTab === 'media');

                  return (
                    <tr key={item.id} className="hover:bg-gray-50 transition-colors">
                      <td className="py-3.5 px-4 text-center font-mono text-gray-400 font-bold">{idx + 1}</td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          {isLinkableEntity ? (
                            <a
                              href={`/entidad/${item.entity_id}`}
                              className="font-bold text-gray-900 hover:underline flex items-center gap-1"
                            >
                              {item.name}
                              <span className="text-gray-400 text-xs font-normal">→</span>
                            </a>
                          ) : (
                            <span className="font-semibold text-gray-900">{item.name}</span>
                          )}
                          {item.official_url && (
                            <a
                              href={item.official_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-gray-100 text-gray-600 hover:bg-gray-200 border border-gray-200"
                              title="Ver en centro de transparencia oficial"
                            >
                              Oficial
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-center text-gray-600 font-mono text-xs">
                        {new Intl.NumberFormat('es-AR').format(item.ad_count)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <div className="font-bold text-gray-900 text-base font-mono">{formatMoney(mid)}</div>
                        <div className="text-xs text-gray-500 font-mono">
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

      {/* 3. Bloque "Quién recibió más pauta en contra" */}
      <section className="bg-white border border-gray-200 rounded shadow-sm p-6 mb-16">
        <div className="border-b border-gray-200 pb-4 mb-6">
          <div className="flex items-center gap-2">
            <span className="inline-block w-2.5 h-2.5 rounded-full bg-red-600"></span>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-gray-900">
              Quién recibió más pauta en contra
            </h2>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Ranking de figuras y espacios atacados por anuncios de terceros clasificados en contra de esa entidad con modelos de lenguaje.
          </p>
        </div>

        {topAttacked.length === 0 ? (
          <div className="py-8 text-center text-gray-500 text-sm">
            No se registraron anuncios de ataque clasificados en esta ventana de tiempo.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {topAttacked.map((item, idx) => {
              const mid = currency === 'usd' ? item.spend_usd_midpoint : item.spend_ars_midpoint;
              const min = currency === 'usd' ? item.spend_usd_min : item.spend_ars_min;
              const max = currency === 'usd' ? item.spend_usd_max : item.spend_ars_max;

              return (
                <div
                  key={item.entity_id}
                  className="flex items-start justify-between p-4 border border-red-100 bg-red-50/30 rounded hover:bg-red-50/60 transition-colors"
                >
                  <div className="flex items-start gap-3">
                    <span className="font-mono text-sm font-bold text-red-700 mt-0.5">#{idx + 1}</span>
                    <div>
                      <a
                        href={`/entidad/${item.entity_id}`}
                        className="font-bold text-gray-900 hover:text-red-700 hover:underline text-base"
                      >
                        {item.name}
                      </a>
                      <p className="text-xs text-gray-500 mt-1 font-mono">
                        {item.ad_count} {item.ad_count === 1 ? 'anuncio en contra' : 'anuncios en contra'}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="font-bold text-red-700 font-mono text-base">{formatMoney(mid)}</div>
                    <div className="text-xs text-gray-500 font-mono">
                      Rango: {formatMoney(min)} – {formatMoney(max)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
