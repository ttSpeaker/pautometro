import React, { useEffect, useRef, useState, useMemo } from 'react';
import { useStore } from '@nanostores/react';
import * as echarts from 'echarts';
import { $currency, $window } from '../stores/filterStore';
import provincesGeoJson from '../data/argentina-provinces.json';
import type { ProvincesData, ProvinceData } from '@gastos/shared';

interface Props {
  initialData: ProvincesData;
}

export const MapDashboard: React.FC<Props> = ({ initialData }) => {
  const currency = useStore($currency);
  const activeWindow = useStore($window);
  const chartRef = useRef<HTMLDivElement>(null);
  const chartInstance = useRef<echarts.ECharts | null>(null);
  const [selectedProvince, setSelectedProvince] = useState<ProvinceData | null>(null);

  const provinces = useMemo(() => {
    let list: ProvinceData[] = [];
    if (initialData.by_window && initialData.by_window[activeWindow]) {
      list = initialData.by_window[activeWindow]!.provinces;
    } else {
      list = initialData.provinces;
    }
    return [...list].sort((a, b) => {
      const valA = currency === 'usd' ? a.spend_usd_midpoint : a.spend_ars_midpoint;
      const valB = currency === 'usd' ? b.spend_usd_midpoint : b.spend_ars_midpoint;
      return valB - valA;
    });
  }, [initialData, activeWindow, currency]);

  const formatMoney = (val: number) => {
    if (currency === 'usd') {
      return `USD ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(val))}`;
    }
    return `ARS ${new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(val))}`;
  };

  const provinceByName = useMemo(() => {
    const map = new Map<string, ProvinceData>();
    for (const p of provinces) {
      map.set(p.name, p);
    }
    return map;
  }, [provinces]);

  const provinceByNameRef = useRef(provinceByName);
  provinceByNameRef.current = provinceByName;

  useEffect(() => {
    if (!chartRef.current) return;

    if (!echarts.getMap('argentina')) {
      echarts.registerMap('argentina', provincesGeoJson as any);
    }

    if (!chartInstance.current) {
      chartInstance.current = echarts.init(chartRef.current);
      chartInstance.current.on('click', (params: any) => {
        if (params.name) {
          const match = provinceByNameRef.current.get(params.name);
          if (match) setSelectedProvince(match);
        }
      });
    }

    const dataPoints = provinces.map((p) => ({
      name: p.name,
      value: currency === 'usd' ? p.spend_usd_midpoint : p.spend_ars_midpoint,
      raw: p,
    }));

    const maxVal = Math.max(...dataPoints.map((d) => d.value), 1);

    const option: echarts.EChartsOption = {
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'item',
        formatter: (params: any) => {
          const prov = provinceByName.get(params.name);
          if (!prov) return `<b>${params.name}</b><br/>Sin datos reportados`;

          const mid = currency === 'usd' ? prov.spend_usd_midpoint : prov.spend_ars_midpoint;
          const min = currency === 'usd' ? prov.spend_usd_min : prov.spend_ars_min;
          const max = currency === 'usd' ? prov.spend_usd_max : prov.spend_ars_max;

          return `
            <div style="font-family: inherit; font-size: 12px; line-height: 1.5; padding: 4px;">
              <div style="font-weight: 700; color: #111827; font-size: 13px; margin-bottom: 2px;">${prov.name}</div>
              <div style="color: #4B5563;">Estimado: <b>${formatMoney(mid)}</b></div>
              <div style="color: #6B7280; font-size: 11px;">Rango oficial: ${formatMoney(min)} – ${formatMoney(max)}</div>
              <div style="color: #9CA3AF; font-size: 11px; margin-top: 4px;">Hacé clic para ver detalle</div>
            </div>
          `;
        },
      },
      visualMap: {
        min: 0,
        max: maxVal,
        left: 'left',
        bottom: 'bottom',
        text: ['Mayor', 'Menor'],
        calculable: true,
        formatter: (v?: string | number | null | Date) => {
          const num = typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : 0;
          const val = Math.round(num || 0);
          return currency === 'usd'
            ? `USD ${new Intl.NumberFormat('es-AR').format(val)}`
            : `$ ${new Intl.NumberFormat('es-AR').format(val)}`;
        },
        inRange: {
          color: ['#F3F4F6', '#D1D5DB', '#9CA3AF', '#4B5563', '#111827'],
        },
        textStyle: {
          color: '#6B7280',
          fontSize: 11,
          fontFamily: 'monospace',
        },
      },
      series: [
        {
          name: 'Gasto por Distrito',
          type: 'map',
          map: 'argentina',
          roam: true,
          scaleLimit: { min: 0.8, max: 4 },
          emphasis: {
            label: { show: true, color: '#FFFFFF', fontSize: 11, fontWeight: 'bold' },
            itemStyle: { areaColor: '#D97706' },
          },
          select: {
            itemStyle: { areaColor: '#059669' },
            label: { show: true, color: '#FFFFFF' },
          },
          itemStyle: {
            borderColor: '#E5E7EB',
            borderWidth: 1,
          },
          data: dataPoints,
        },
      ],
    };

    chartInstance.current.setOption(option, true);

    const handleResize = () => chartInstance.current?.resize();
    window.addEventListener('resize', handleResize);

    const resizeObserver = new ResizeObserver(() => {
      chartInstance.current?.resize();
    });
    if (chartRef.current) {
      resizeObserver.observe(chartRef.current);
    }

    // Garantizar ajuste de tamaño tras el primer ciclo de render
    const t = setTimeout(() => chartInstance.current?.resize(), 50);
    return () => {
      clearTimeout(t);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [provinces, currency, provinceByName]);

  useEffect(() => {
    if (selectedProvince) {
      const updated = provinceByName.get(selectedProvince.name);
      if (updated) setSelectedProvince(updated);
    }
  }, [provinces, provinceByName]);

  return (
    <div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mb-12">
        {/* Mapa Interactivo ECharts (7 cols) */}
        <div className="lg:col-span-7 bg-white p-6 border border-gray-200 rounded shadow-sm">
          <div className="flex items-center justify-between mb-4 border-b border-gray-100 pb-3">
            <div>
              <h2 className="text-lg font-bold text-gray-900">Mapa Coroplético Federal</h2>
              <p className="text-xs text-gray-500">Distribución de pauta electoral en las 24 jurisdicciones.</p>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono text-gray-400">
              <span>Ventana: {activeWindow.toUpperCase()}</span>
              <span>Moneda: {currency.toUpperCase()}</span>
            </div>
          </div>

          <div
            ref={chartRef}
            style={{ width: '100%', height: '540px' }}
            className="cursor-pointer"
          />
          <div className="text-center text-xs text-gray-400 mt-2 font-mono">
            Podés hacer zoom y arrastrar el mapa. Clic en una provincia para seleccionarla.
          </div>
        </div>

        {/* Panel Lateral: Ranking por Distrito (5 cols) */}
        <div className="lg:col-span-5 flex flex-col gap-6">
          {/* Card de selección */}
          {selectedProvince && (
            <div className="bg-amber-50/70 border border-amber-200 rounded p-4">
              <div className="flex justify-between items-start">
                <div>
                  <span className="text-xs font-bold text-amber-800 uppercase tracking-wider font-mono">
                    Jurisdicción Seleccionada
                  </span>
                  <h3 className="text-xl font-extrabold text-gray-900 mt-0.5">
                    {selectedProvince.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedProvince(null)}
                  className="text-xs text-gray-400 hover:text-gray-700 font-mono"
                >
                  [Cerrar]
                </button>
              </div>

              <div className="mt-3 pt-3 border-t border-amber-200/60">
                <div className="text-2xl font-extrabold text-gray-900 font-mono">
                  {formatMoney(
                    currency === 'usd' ? selectedProvince.spend_usd_midpoint : selectedProvince.spend_ars_midpoint
                  )}
                </div>
                <div className="text-xs text-gray-600 font-mono mt-1">
                  Rango oficial: {formatMoney(
                    currency === 'usd' ? selectedProvince.spend_usd_min : selectedProvince.spend_ars_min
                  )} – {formatMoney(
                    currency === 'usd' ? selectedProvince.spend_usd_max : selectedProvince.spend_ars_max
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Ranking completo */}
          <div className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden flex-grow flex flex-col">
            <div className="p-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
              <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider font-mono">
                Ranking por Jurisdicción
              </h3>
              <span className="text-xs text-gray-500 font-mono">24 distritos</span>
            </div>

            <div className="overflow-y-auto max-h-[460px] divide-y divide-gray-100">
              {provinces.map((p, idx) => {
                const mid = currency === 'usd' ? p.spend_usd_midpoint : p.spend_ars_midpoint;
                const min = currency === 'usd' ? p.spend_usd_min : p.spend_ars_min;
                const max = currency === 'usd' ? p.spend_usd_max : p.spend_ars_max;
                const isSelected = selectedProvince?.province_id === p.province_id;

                return (
                  <div
                    key={p.province_id}
                    onClick={() => setSelectedProvince(p)}
                    className={`p-3.5 flex items-center justify-between cursor-pointer transition-colors ${
                      isSelected ? 'bg-amber-50/80 border-l-4 border-amber-600' : 'hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs font-bold text-gray-400 w-5 text-right">
                        #{idx + 1}
                      </span>
                      <div>
                        <div className="font-bold text-sm text-gray-900">{p.name}</div>
                        <div className="text-xs text-gray-400 font-mono">{p.province_id}</div>
                      </div>
                    </div>

                    <div className="text-right">
                      <div className="font-bold text-gray-900 font-mono text-sm">
                        {formatMoney(mid)}
                      </div>
                      <div className="text-xs text-gray-400 font-mono">
                        {formatMoney(min)} – {formatMoney(max)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Nota metodológica de datos geográficos */}
      <section className="bg-white border border-gray-200 rounded p-6 shadow-sm mb-16">
        <h3 className="text-sm font-bold text-gray-900 uppercase tracking-wider mb-2 font-mono">
          Origen de Datos Geográficos y Pipeline
        </h3>
        <p className="text-xs text-gray-600 leading-relaxed max-w-4xl">
          Las métricas geográficas se derivan de los reportes oficiales de micro-segmentación territorial de Google Ads Transparency Center (conjunto público de datos <code>google_political_ads.geo_spend</code>) y la segmentación regional de Meta Ad Library. Las inversiones en pesos argentinos son deflactadas a USD MEP histórico en cada período y mapeadas sobre la cartografía oficial del Instituto Geográfico Nacional (IGN) para las 23 provincias y la Ciudad Autónoma de Buenos Aires.
        </p>
      </section>
    </div>
  );
};
