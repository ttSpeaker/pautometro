import React, { useEffect, useRef, useState, useMemo } from 'react';
import { useStore } from '@nanostores/react';
import * as echarts from 'echarts';
import { $currency, $window, type TimeWindow } from '../stores/filterStore';
import provincesGeoJson from '../data/argentina-provinces.json';
import type { ProvincesData, ProvinceData } from '@gastos/shared';
import { useShowMore } from './useShowMore';
import { ExportButton, type ExportRow } from './ExportButton';

interface Props {
  initialData: ProvincesData;
}

/** Escala del mapa, como fracción de la provincia con más gasto. */
const LEVELS = [
  { from: 0.4, color: '#0F172A' },
  { from: 0.15, color: '#1D4ED8' },
  { from: 0.05, color: '#38BDF8' },
  { from: 0.015, color: '#BAE6FD' },
  { from: 0, color: '#E2E8F0' },
];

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

  const maxVal = Math.max(...provinces.map((p) => (currency === 'usd' ? p.spend_usd_midpoint : p.spend_ars_midpoint)), 1);
  const [visibleProvinces, showMore] = useShowMore(provinces, 10, ['provincia', 'provincias']);
  const selected = provinces.find((p) => p.province_id === selectedProvinceId);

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

  const formatShort = (val: number) =>
    `${currency.toUpperCase()} ${new Intl.NumberFormat('es-AR', { notation: 'compact', maximumFractionDigits: 1 }).format(val)}`;
  const midOf = (p: ProvinceData) => (currency === 'usd' ? p.spend_usd_midpoint : p.spend_ars_midpoint);
  const rangeOf = (p: ProvinceData) =>
    currency === 'usd'
      ? `${formatMoney(p.spend_usd_min)} – ${formatMoney(p.spend_usd_max)}`
      : `${formatMoney(p.spend_ars_min)} – ${formatMoney(p.spend_ars_max)}`;
  const pctOf = (p: ProvinceData) =>
    (nationalTotal > 0 ? midOf(p) / nationalTotal : 0).toLocaleString('es-AR', { style: 'percent', maximumFractionDigits: 1 });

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
            </div>
          `;
        },
      },
      visualMap: {
        type: 'piecewise',
        show: false,
        pieces: LEVELS.map((level, i) => ({
          min: maxVal * level.from,
          max: i === 0 ? maxVal : maxVal * LEVELS[i - 1]!.from,
          color: level.color,
        })),
      },
      series: [
        {
          name: 'Gasto por Distrito',
          type: 'map',
          map: 'argentina',
          // Encuadra el continente y las Malvinas: con la Antártida las provincias quedan ilegibles
          boundingCoords: [[-74, -21.5], [-53, -55.8]],
          left: 0,
          right: 0,
          top: 8,
          bottom: 8,
          selectedMode: 'single',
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
  }, [provinces, currency, provinceByName, nationalTotal, maxVal]);

  return (
    <div className="space-y-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <section className="lg:col-span-7 bg-white p-4 sm:p-6 border border-slate-200 rounded">
          <h2 className="text-lg font-bold text-slate-900">Gasto por provincia</h2>
          <p className="text-xs text-slate-500 mt-1">Tocá una provincia para ver su monto.</p>

          <div ref={chartRef} className="w-full h-[440px] md:h-[600px] mt-3 cursor-pointer" />

          <div aria-live="polite" className="min-h-[64px] mt-3 border-t border-slate-100 pt-3 text-sm">
            {selected ? (
              <>
                <p>
                  <b className="text-slate-900">{selected.name}</b>: <b className="text-slate-900">{formatMoney(midOf(selected))}</b>
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Rango oficial: {rangeOf(selected)} · {pctOf(selected)} de lo asignado a provincias
                </p>
              </>
            ) : (
              <p className="text-xs text-slate-500">Ninguna provincia seleccionada.</p>
            )}
          </div>

          <ul className="flex flex-wrap gap-x-4 gap-y-1.5 mt-2 text-xs text-slate-600">
            {LEVELS.map((level, i) => (
              <li key={level.color} className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs border border-slate-300" style={{ backgroundColor: level.color }} />
                {level.from > 0 ? `Más de ${formatShort(maxVal * level.from)}` : `Hasta ${formatShort(maxVal * LEVELS[i - 1]!.from)}`}
              </li>
            ))}
          </ul>
          <p className="text-xs text-slate-500 mt-3">
            El recuadro no muestra la Antártida Argentina ni las islas del Atlántico Sur más alejadas, que integran Tierra del Fuego.
          </p>
        </section>

        <section className="lg:col-span-5 self-start bg-white border border-slate-200 rounded">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold text-slate-900">Las 24 jurisdicciones</h2>
            <ExportButton dataset="jurisdicciones" getRows={getExportRows} disabled={provinces.length === 0} />
          </div>
          <ol className="divide-y divide-slate-100">
            {visibleProvinces.map((p, idx) => (
              <li key={p.province_id} className={`px-4 py-3 ${p.province_id === selectedProvinceId ? 'bg-slate-100' : ''}`}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="flex items-baseline font-bold text-slate-900 min-w-0">
                    <span className="w-6 flex-shrink-0 text-xs text-slate-500">{idx + 1}</span>
                    {p.name}
                  </span>
                  <span className="font-bold text-slate-900 whitespace-nowrap">{formatMoney(midOf(p))}</span>
                </div>
                <div className="flex flex-wrap justify-between gap-x-3 pl-6 text-xs text-slate-500">
                  <span>{pctOf(p)} de lo asignado</span>
                  <span>Rango: {rangeOf(p)}</span>
                </div>
              </li>
            ))}
          </ol>
          {showMore && <div className="p-3 border-t border-slate-100">{showMore}</div>}
        </section>
      </div>

      {/* Sección Pauta Extraterritorial */}
      {SHOW_EXTRATERRITORIAL && (
      <section className="bg-white border border-slate-200 rounded p-4 sm:p-6 space-y-4">
        <div className="border-b border-slate-200 pb-3 sm:pb-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900">
              Pauta Extraterritorial: Provincias Pautando Fuera de su Distrito
            </h2>
            <span className="text-xs text-slate-500">
              {(((initialData as any).extraterritorial_spend || []) as any[]).length} actores con gasto segmentado &gt; USD 1.000
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-3xl leading-relaxed">
            Gasto histórico de las cuentas oficiales de gobiernos y mandatarios provinciales, ponderado por el porcentaje de difusión en cada provincia (Meta) o por la única provincia declarada (Google).
          </p>
        </div>

        {(!((initialData as any).extraterritorial_spend) || ((initialData as any).extraterritorial_spend as any[]).length === 0) ? (
          <div className="py-8 text-center text-slate-500 text-xs">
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
                      <span className="text-xs text-slate-500 whitespace-nowrap">
                        Distrito: {actor.home_jurisdiction}
                      </span>
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap tabular-nums">
                        {Math.round(actor.outside_pct)}% fuera de su distrito
                      </span>
                    </div>

                    <div className="text-left sm:text-right flex-shrink-0">
                      <span className="text-xs text-slate-500 mr-2">Gasto territorial:</span>
                      <span className="font-bold text-sm text-slate-900 tabular-nums">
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
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-y-1.5 gap-x-4 text-xs">
                    <div className="flex items-center gap-3 text-slate-600">
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className="w-2 h-2 rounded-xs bg-[#1E293B] inline-block flex-shrink-0" />
                        <span>Local ({actor.home_jurisdiction}):</span>
                        <b className="text-slate-900 tabular-nums">{formatMoney(localSpend)}</b>
                        <span className="text-slate-500 font-normal">({Math.round(localPct)}%)</span>
                      </div>
                      <div className="flex items-center gap-1.5 whitespace-nowrap">
                        <span className="w-2 h-2 rounded-xs bg-[#D97706] inline-block flex-shrink-0" />
                        <span>Extraterritorial:</span>
                        <b className="text-[#D97706] tabular-nums">{formatMoney(outsideSpend)}</b>
                        <span className="text-slate-500 font-normal">({Math.round(outsidePct)}%)</span>
                      </div>
                    </div>

                    {actor.top_outside_jurisdictions && actor.top_outside_jurisdictions.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-slate-500">
                        <span className="text-xs text-slate-500">Destinos:</span>
                        {actor.top_outside_jurisdictions.map((dest) => (
                          <span
                            key={dest.province}
                            className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200"
                          >
                            {dest.province}
                            <span className="ml-1 text-slate-500 tabular-nums">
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
        <h3 className="font-bold text-slate-900 text-sm">Cómo se reparte el gasto entre provincias</h3>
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
