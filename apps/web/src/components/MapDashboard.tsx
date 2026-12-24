import React, { useEffect, useRef, useState, useMemo } from 'react';
import { useStore } from '@nanostores/react';
import * as echarts from 'echarts';
import { $currency, $window, type TimeWindow } from '../stores/filterStore';
import provincesGeoJson from '../data/argentina-provinces.json';
import type { ProvincesData, ProvinceData } from '@gastos/shared';
import { ExportButton, type ExportRow } from './ExportButton';

interface Props {
  initialData: ProvincesData;
}

// Oculta hasta que el reparto por provincia se pondere con datos reales
const SHOW_EXTRATERRITORIAL: boolean = false;

export const MapDashboard: React.FC<Props> = ({ initialData }) => {
  const currency = useStore($currency, { ssr: 'initial' });
  const activeWindow = useStore($window, { ssr: 'initial' });
  const chartRef = useRef<HTMLDivElement>(null);
  const chartInstance = useRef<echarts.ECharts | null>(null);
  const [selectedProvinceId, setSelectedProvinceId] = useState<string | null>(null);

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

  const unallocated = (
    initialData as ProvincesData & {
      unallocated_spend?: Record<TimeWindow, Pick<ProvinceData, 'spend_usd_midpoint' | 'spend_ars_midpoint'>>;
    }
  ).unallocated_spend?.[activeWindow];

  const nationalTotal = useMemo(() => {
    return provinces.reduce((acc, p) => {
      return acc + (currency === 'usd' ? p.spend_usd_midpoint : p.spend_ars_midpoint);
    }, 0);
  }, [provinces, currency]);

  const getExportRows = (): ExportRow[] =>
    provinces.map((p, idx) => ({
      posicion: idx + 1,
      jurisdiccion_id: p.province_id,
      jurisdiccion: p.name,
      ventana: activeWindow,
      gasto_usd_min: p.spend_usd_min,
      gasto_usd_max: p.spend_usd_max,
      gasto_usd_punto_medio: p.spend_usd_midpoint,
      gasto_ars_min: p.spend_ars_min,
      gasto_ars_max: p.spend_ars_max,
      gasto_ars_punto_medio: p.spend_ars_midpoint,
      actualizado: initialData.last_updated,
    }));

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
          if (match) {
            setSelectedProvinceId((prev) => (prev === match.province_id ? null : match.province_id));
          }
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
          const pct = nationalTotal > 0 ? ((mid / nationalTotal) * 100).toFixed(1) : '0.0';

          return `
            <div style="font-family: inherit; font-size: 12px; line-height: 1.5; padding: 4px;">
              <div style="font-weight: 700; color: #0F172A; font-size: 13px; margin-bottom: 2px;">${prov.name}</div>
              <div style="color: #475569;">Inversión: <b>${formatMoney(mid)}</b> (${pct}% de lo asignado)</div>
              <div style="color: #64748B; font-size: 11px;">Rango oficial: ${formatMoney(min)} – ${formatMoney(max)}</div>
              <div style="color: #94A3B8; font-size: 11px; margin-top: 4px;">Clic para ver desglose en el ranking</div>
            </div>
          `;
        },
      },
      visualMap: {
        type: 'piecewise',
        splitNumber: 5,
        min: 0,
        max: maxVal,
        left: '2%',
        bottom: '2%',
        pieces: [
          { min: maxVal * 0.4, label: 'Muy alta', color: '#0F172A' },
          { min: maxVal * 0.15, max: maxVal * 0.4, label: 'Alta', color: '#1D4ED8' },
          { min: maxVal * 0.05, max: maxVal * 0.15, label: 'Media', color: '#38BDF8' },
          { min: maxVal * 0.015, max: maxVal * 0.05, label: 'Moderada', color: '#BAE6FD' },
          { max: maxVal * 0.015, label: 'Baja', color: '#E2E8F0' },
        ],
        textStyle: {
          color: '#475569',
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
            label: { show: true, color: '#0F172A', fontSize: 11, fontWeight: 'bold' },
            itemStyle: { areaColor: '#FED7AA', borderColor: '#EA580C', borderWidth: 1.2 },
          },
          select: {
            itemStyle: { areaColor: '#38BDF8', borderColor: '#0284C7', borderWidth: 1.5 },
            label: { show: true, color: '#0F172A', fontWeight: 'bold' },
          },
          itemStyle: {
            borderColor: '#94A3B8',
            borderWidth: 0.8,
            areaColor: '#E2E8F0',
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

    const t = setTimeout(() => chartInstance.current?.resize(), 50);
    return () => {
      clearTimeout(t);
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
    };
  }, [provinces, currency, provinceByName, nationalTotal]);

  return (
    <div className="space-y-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Mapa Interactivo ECharts (7 cols) - Altura móvil: h-[340px] md:h-[540px] */}
        <div className="lg:col-span-7 bg-white p-4 sm:p-6 border border-slate-200 rounded">
          <div className="flex items-center justify-between mb-4 border-b border-slate-100 pb-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Mapa Coroplético Federal</h2>
              <p className="text-xs text-slate-500">Distribución de pauta electoral en las 24 jurisdicciones.</p>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono text-slate-400">
              <span>{currency.toUpperCase()}</span>
            </div>
          </div>

          <div
            ref={chartRef}
            className="w-full h-[340px] md:h-[540px] cursor-pointer"
          />
          <div className="text-center text-xs text-slate-400 mt-2 font-mono">
            Podés hacer zoom y arrastrar el mapa. Clic en una provincia para desplegar su ficha.
          </div>
        </div>

        {/* Panel Lateral: Ranking por Distrito con Acordeón Inline (5 cols) */}
        <div className="lg:col-span-5 flex flex-col gap-4">
          <div className="bg-white border border-slate-200 rounded overflow-hidden flex-grow flex flex-col">
            <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-sm text-slate-900 uppercase tracking-wider font-mono">
                Ranking de Jurisdicciones
              </h3>
              <div className="flex items-center gap-3">
                <span className="text-xs text-slate-500 font-mono">24 distritos</span>
                <ExportButton dataset="jurisdicciones" getRows={getExportRows} disabled={provinces.length === 0} />
              </div>
            </div>

            <div className="divide-y divide-slate-100 overflow-y-auto max-h-[580px]">
              {provinces.map((p, idx) => {
                const mid = currency === 'usd' ? p.spend_usd_midpoint : p.spend_ars_midpoint;
                const min = currency === 'usd' ? p.spend_usd_min : p.spend_ars_min;
                const max = currency === 'usd' ? p.spend_usd_max : p.spend_ars_max;
                const isExpanded = selectedProvinceId === p.province_id;
                const pctNational = nationalTotal > 0 ? ((mid / nationalTotal) * 100).toFixed(1) : '0.0';

                return (
                  <div
                    key={p.province_id}
                    onClick={() => setSelectedProvinceId((prev) => (prev === p.province_id ? null : p.province_id))}
                    className={`p-3.5 transition-colors cursor-pointer ${
                      isExpanded ? 'bg-slate-50 border-l-4 border-slate-900' : 'hover:bg-slate-50/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="font-mono text-xs font-bold text-slate-400 w-5 text-right flex-shrink-0">
                          #{idx + 1}
                        </span>
                        <div className="min-w-0">
                          <span className="font-bold text-slate-900 text-sm truncate block">{p.name}</span>
                          <span className="text-[11px] text-slate-500 font-mono">
                            {pctNational}% de lo asignado a provincias
                          </span>
                        </div>
                      </div>

                      <div className="text-right flex-shrink-0 flex items-center gap-2">
                        <div>
                          <div className="font-bold text-slate-900 font-mono text-sm tabular-nums">
                            {formatMoney(mid)}
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono whitespace-nowrap">
                            {isExpanded ? 'Ocultar ▲' : 'Detalle ▼'}
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Detalle: solo datos presentes en provinces.json */}
                    {isExpanded && (
                      <div className="mt-3 pt-3 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-white p-3 rounded border border-slate-200/60 text-xs">
                        <div>
                          <span className="text-slate-500 font-mono block text-[11px]">Inversión estimada</span>
                          <span className="font-bold text-slate-900 font-mono tabular-nums">{formatMoney(mid)}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 font-mono block text-[11px]">Sobre lo asignado a provincias</span>
                          <span className="font-bold text-slate-900 font-mono tabular-nums">{pctNational}%</span>
                        </div>
                        <div className="sm:col-span-2">
                          <span className="text-slate-500 font-mono block text-[11px]">Rango oficial</span>
                          <span className="font-bold text-slate-900 font-mono tabular-nums">
                            {formatMoney(min)} – {formatMoney(max)}
                          </span>
                        </div>
                        <p className="sm:col-span-2 text-[11px] leading-relaxed text-slate-500">
                          Avisos{activeWindow === 'all' ? '' : ' iniciados en el período'}: Meta según el porcentaje mostrado
                          en la provincia; Google solo si declaran una única provincia.
                        </p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Sección Pauta Extraterritorial */}
      {SHOW_EXTRATERRITORIAL && (
      <section className="bg-white border border-slate-200 rounded p-4 sm:p-6 space-y-4">
        <div className="border-b border-slate-200 pb-3 sm:pb-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
              Pauta Extraterritorial: Provincias Pautando Fuera de su Distrito
            </h2>
            <span className="text-xs text-slate-500 font-mono">
              {(((initialData as any).extraterritorial_spend || []) as any[]).length} actores con gasto segmentado &gt; USD 1.000
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-3xl leading-relaxed">
            Gasto histórico de las cuentas oficiales de gobiernos y mandatarios provinciales, ponderado por el porcentaje de difusión en cada provincia (Meta) o por la única provincia declarada (Google).
          </p>
        </div>

        {(!((initialData as any).extraterritorial_spend) || ((initialData as any).extraterritorial_spend as any[]).length === 0) ? (
          <div className="py-8 text-center text-slate-500 text-xs font-mono">
            No se registran actores provinciales con inversión segmentada fuera de distrito en este período.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {(((initialData as any).extraterritorial_spend || []) as Array<{
              entity_id: string;
              entity_name: string;
              home_jurisdiction: string;
              total_targeted_usd: number;
              total_targeted_ars?: number;
              local_spend_usd: number;
              local_spend_ars?: number;
              outside_spend_usd: number;
              outside_spend_ars?: number;
              outside_pct: number;
              top_outside_jurisdictions: Array<{ province: string; spend_usd: number; spend_ars?: number }>;
            }>).map((actor) => {
              const totalSpend =
                currency === 'usd'
                  ? actor.total_targeted_usd
                  : actor.total_targeted_ars ?? actor.total_targeted_usd * 1200;
              const localSpend =
                currency === 'usd'
                  ? actor.local_spend_usd
                  : actor.local_spend_ars ?? actor.local_spend_usd * 1200;
              const outsideSpend =
                currency === 'usd'
                  ? actor.outside_spend_usd
                  : actor.outside_spend_ars ?? actor.outside_spend_usd * 1200;

              const localPct = totalSpend > 0 ? (localSpend / totalSpend) * 100 : 0;
              const outsidePct = totalSpend > 0 ? (outsideSpend / totalSpend) * 100 : 0;

              return (
                <div key={actor.entity_id} className="border-b border-slate-200 py-4 space-y-2.5 last:border-b-0">
                  <div className="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <a
                        href={`/entidad/${actor.entity_id}`}
                        className="font-bold text-sm sm:text-base text-slate-900 hover:text-blue-700 hover:underline truncate"
                      >
                        {actor.entity_name}
                      </a>
                      <span className="text-xs text-slate-500 font-mono whitespace-nowrap">
                        Distrito: {actor.home_jurisdiction}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap tabular-nums">
                        {Math.round(actor.outside_pct)}% fuera de su distrito
                      </span>
                    </div>

                    <div className="text-left sm:text-right flex-shrink-0">
                      <span className="font-mono text-xs text-slate-400 mr-2">Gasto territorial:</span>
                      <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                        {formatMoney(totalSpend)}
                      </span>
                    </div>
                  </div>

                  {/* Barra horizontal dividida: Local #1E293B vs Extraterritorial #D97706 */}
                  <div className="h-2.5 rounded-sm overflow-hidden flex bg-slate-100" role="progressbar" aria-label="Distribución local vs extraterritorial">
                    <div
                      className="bg-[#1E293B] transition-all duration-300"
                      style={{ width: `${localPct}%` }}
                      title={`Local (${actor.home_jurisdiction}): ${Math.round(localPct)}% (${formatMoney(localSpend)})`}
                    />
                    <div
                      className="bg-[#D97706] transition-all duration-300"
                      style={{ width: `${outsidePct}%` }}
                      title={`Extraterritorial: ${Math.round(outsidePct)}% (${formatMoney(outsideSpend)})`}
                    />
                  </div>

                  {/* Desglose de inversión y destinos principales */}
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-y-1.5 gap-x-4 text-xs font-mono">
                    <div className="flex items-center gap-3 text-slate-600">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className="w-2 h-2 rounded-xs bg-[#1E293B] inline-block flex-shrink-0" />
                        <span>Local ({actor.home_jurisdiction}):</span>
                        <b className="text-slate-900 tabular-nums">{formatMoney(localSpend)}</b>
                        <span className="text-slate-400 font-normal">({Math.round(localPct)}%)</span>
                      </div>
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className="w-2 h-2 rounded-xs bg-[#D97706] inline-block flex-shrink-0" />
                        <span>Extraterritorial:</span>
                        <b className="text-[#D97706] tabular-nums">{formatMoney(outsideSpend)}</b>
                        <span className="text-slate-400 font-normal">({Math.round(outsidePct)}%)</span>
                      </div>
                    </div>

                    {actor.top_outside_jurisdictions && actor.top_outside_jurisdictions.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-slate-500">
                        <span className="text-[11px] text-slate-400">Destinos:</span>
                        {actor.top_outside_jurisdictions.map((dest) => (
                          <span
                            key={dest.province}
                            className="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200"
                          >
                            {dest.province}
                            <span className="ml-1 text-slate-400 tabular-nums">
                              {formatMoney(currency === 'usd' ? dest.spend_usd : dest.spend_ars ?? dest.spend_usd * 1200)}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      )}

      {/* Nota Metodológica Territorial */}
      <section className="bg-white border border-slate-200 rounded p-4 sm:p-6 text-xs text-slate-600 space-y-2">
        <h3 className="font-bold text-slate-900 text-sm">Metodología de Distribución Geográfica</h3>
        <p className="leading-relaxed">
          El ranking suma los rangos de gasto de los avisos. En Meta, cada aviso se reparte según el porcentaje de su difusión en cada provincia que informa la plataforma; es una proporción de difusión, no un monto informado por provincia. Google no publica esos porcentajes, así que solo se asignan sus avisos con una única provincia. Cada aviso se cuenta en el período en que empezó y se convierte a USD MEP con la cotización de su fecha.
          {unallocated && (
            <> Quedan fuera {formatMoney(currency === 'usd' ? unallocated.spend_usd_midpoint : unallocated.spend_ars_midpoint)} que no se pueden asignar a una provincia.</>
          )}
        </p>
      </section>
    </div>
  );
};

export default MapDashboard;
