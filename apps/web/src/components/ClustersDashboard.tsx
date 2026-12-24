import React, { useMemo } from 'react';
import { useStore } from '@nanostores/react';
import { $currency, $window } from '../stores/filterStore';
import type { ClustersData } from '@gastos/shared';

interface Props {
  initialData: ClustersData;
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

export const ClustersDashboard: React.FC<Props> = ({ initialData }) => {
  const currency = useStore($currency);
  const activeWindow = useStore($window);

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

  const hasClusters = initialData.layer_a.length > 0 || initialData.layer_c.length > 0;

  const renderClusterLabel = (cl: ClustersData['layer_a'][0]) => {
    const rawLabel = cl.label
      .replace(/\bClústeres\b/g, 'Bloques coordinados')
      .replace(/\bClúster\b/g, 'Bloque coordinado');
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

  return (
    <div className="space-y-12 sm:space-y-16">
      {/* 1. SECCIÓN SUPERIOR: Bloques Coordinados Detectados */}
      <section className="bg-white border border-slate-200 rounded p-4 sm:p-6">
        <div className="border-b border-slate-200 pb-4 mb-6">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Bloques Coordinados Detectados
          </h2>
          <p className="text-xs text-slate-500 mt-1 max-w-3xl leading-relaxed">
            Agrupaciones algorítmicas de anunciantes según dos capas complementarias: <b>Capa A</b> (metadatos duros compartidos como Byline o ID de transparencia) y <b>Capa C</b> (similitud de comportamiento en inversión por objetivo y postura con correlación coseno ≥ 0,80 en cuentas no oficiales).
          </p>
        </div>

        {!hasClusters ? (
          <div className="bg-slate-50 border border-slate-200 rounded p-6 text-center">
            <p className="text-sm font-semibold text-slate-800 mb-1">
              Sin bloques coordinados automáticos en la muestra actual
            </p>
            <p className="text-xs text-slate-500 max-w-2xl mx-auto">
              El motor de agrupamiento requiere al menos 2 anunciantes distintos que compartan Byline oficial, anuncios idénticos en una ventana de 14 días (Capa A), o vectores de inversión con correlación ≥ 0,80 y al menos 3 anuncios clasificados (Capa C).
            </p>
          </div>
        ) : (
          <div className="space-y-8">
            {/* Capa A */}
            {initialData.layer_a.length > 0 && (
              <div>
                <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3 font-mono">
                  Capa A · Metadatos Duros y Anuncios Compartidos
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {initialData.layer_a.map((cl) => (
                    <div key={cl.id} className="p-4 border border-slate-200 rounded bg-[#FCFCFD]">
                      <div className="font-bold text-sm text-slate-900 mb-1">{renderClusterLabel(cl)}</div>
                      <div className="text-xs text-slate-500 mb-3 font-mono">
                        {cl.members.length} páginas asociadas
                      </div>
                      <ul className="text-xs space-y-1.5 divide-y divide-slate-100">
                        {cl.members.map((m) => (
                          <li key={m.advertiser_id} className="pt-1.5 flex justify-between items-center">
                            <span className="font-medium text-slate-800 inline-flex items-center gap-1.5">
                              {m.name}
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
                  ))}
                </div>
              </div>
            )}

            {/* Capa C */}
            {initialData.layer_c.length > 0 && (
              <div>
                <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-3 font-mono">
                  Capa C · Comportamiento de Campaña (Similitud Coseno)
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {initialData.layer_c.map((cl) => (
                    <div key={cl.id} className="p-4 border border-slate-200 rounded bg-[#FCFCFD]">
                      <div className="font-bold text-sm text-slate-900 mb-1">{renderClusterLabel(cl)}</div>
                      <div className="text-xs text-slate-500 mb-3 font-mono">
                        {cl.members.length} páginas vinculadas
                      </div>
                      <ul className="text-xs space-y-1.5 divide-y divide-slate-100">
                        {cl.members.map((m) => (
                          <li key={m.advertiser_id} className="pt-1.5 flex justify-between items-center">
                            <span className="font-medium text-slate-800 inline-flex items-center gap-1.5">
                              {m.name}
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
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. SECCIÓN INFERIOR: Cuentas Sin Afiliación Verificada (Mobile Stacked + Desktop Table) */}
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
            <div className="text-xs text-slate-400 font-mono">
              Moneda: {currency.toUpperCase()}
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
                        {adv.name}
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
                    className="text-amber-800 hover:underline font-medium"
                  >
                    Aportar evidencia &rarr;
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
                      <div className="font-semibold text-slate-900">{adv.name}</div>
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
                        ¿Sabés quién está detrás? Aportá evidencia
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default ClustersDashboard;
