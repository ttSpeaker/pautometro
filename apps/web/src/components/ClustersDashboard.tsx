import React, { useMemo } from 'react';
import { useStore } from '@nanostores/react';
import { $currency, $window } from '../stores/filterStore';
import type { ClustersData } from '@gastos/shared';

interface Props {
  initialData: ClustersData;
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

    // Si metrics tiene entity_id y entity_name y el label contiene entityName
    if (entityId && entityName && rawLabel.includes(entityName)) {
      const idx = rawLabel.indexOf(entityName);
      const before = rawLabel.slice(0, idx);
      const after = rawLabel.slice(idx + entityName.length);
      return (
        <>
          {before}
          <a
            href={`/entidad/${entityId}`}
            className="text-blue-600 hover:underline font-bold"
          >
            {entityName}
          </a>
          {after}
        </>
      );
    }

    // Fallback: si el label aún contiene el formato [slug]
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
            className="text-blue-600 hover:underline font-bold"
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
    <div>
      {/* 1. SECCIÓN SUPERIOR: Bloques Coordinados Detectados */}
      <section className="bg-white border border-gray-200 rounded shadow-sm p-6 mb-12">
        <div className="border-b border-gray-200 pb-4 mb-6">
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-gray-900">
            Bloques Coordinados Detectados
          </h2>
          <p className="text-xs text-gray-500 mt-1 max-w-3xl">
            Agrupaciones algorítmicas de anunciantes según dos capas complementarias: <b>Capa A</b> (metadatos duros compartidos como Byline o ID de transparencia) y <b>Capa C</b> (similitud de comportamiento en inversión por objetivo y postura con similitud coseno ≥ 0,80 en cuentas no oficiales).
          </p>
        </div>

        {!hasClusters ? (
          <div className="bg-gray-50 border border-gray-200 rounded p-6 text-center">
            <p className="text-sm font-semibold text-gray-800 mb-1">
              Sin bloques coordinados automáticos en la muestra actual
            </p>
            <p className="text-xs text-gray-500 max-w-2xl mx-auto">
              El motor de agrupamiento requiere al menos 2 anunciantes distintos que compartan Byline oficial, anuncios idénticos en una ventana de 14 días (Capa A), o vectores de inversión con correlación ≥ 0,80 y al menos 3 anuncios clasificados (Capa C).
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Capa A */}
            {initialData.layer_a.length > 0 && (
              <div>
                <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">
                  Capa A · Metadatos Duros y Anuncios Compartidos
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {initialData.layer_a.map((cl) => (
                    <div key={cl.id} className="p-4 border border-gray-200 rounded bg-[#FCFCFD]">
                      <div className="font-bold text-sm text-gray-900 mb-1">{renderClusterLabel(cl)}</div>
                      <div className="text-xs text-gray-500 mb-3 font-mono">
                        {cl.members.length} páginas asociadas
                      </div>
                      <ul className="text-xs space-y-1.5 divide-y divide-gray-100">
                        {cl.members.map((m) => (
                          <li key={m.advertiser_id} className="pt-1.5 flex justify-between items-center">
                            <span className="font-medium text-gray-800 inline-flex items-center gap-1.5">
                              {m.name}
                              {m.is_official && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                  Oficial
                                </span>
                              )}
                            </span>
                            <span className="font-mono text-gray-500">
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
                <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider mb-3">
                  Capa C · Comportamiento de Campaña (Similitud Coseno)
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {initialData.layer_c.map((cl) => (
                    <div key={cl.id} className="p-4 border border-gray-200 rounded bg-[#FCFCFD]">
                      <div className="font-bold text-sm text-gray-900 mb-1">{renderClusterLabel(cl)}</div>
                      <div className="text-xs text-gray-500 mb-3 font-mono">
                        {cl.members.length} páginas vinculadas
                      </div>
                      <ul className="text-xs space-y-1.5 divide-y divide-gray-100">
                        {cl.members.map((m) => (
                          <li key={m.advertiser_id} className="pt-1.5 flex justify-between items-center">
                            <span className="font-medium text-gray-800 inline-flex items-center gap-1.5">
                              {m.name}
                              {m.is_official && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                                  Oficial
                                </span>
                              )}
                            </span>
                            <span className="font-mono text-gray-500">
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

      {/* 2. SECCIÓN INFERIOR: Tabla de Cuentas Sin Verificar */}
      <section className="bg-white border border-gray-200 rounded shadow-sm overflow-hidden mb-16">
        <div className="p-6 border-b border-gray-200">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-gray-900">
                Top Cuentas y Páginas Sin Afiliación Verificada
              </h2>
              <p className="text-xs text-gray-500 mt-1">
                Anunciantes registrados en Meta y Google Ads sin afiliación oficial verificada ordenados por volumen de inversión.
              </p>
            </div>
            <div className="text-xs text-gray-400 font-mono">
              Moneda: {currency.toUpperCase()}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-500 uppercase tracking-wider font-mono">
              <tr>
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4">Nombre de la Página / Anunciante</th>
                <th className="py-3 px-4 text-center">Plataforma</th>
                <th className="py-3 px-4 text-center">Anuncios</th>
                <th className="py-3 px-4 text-right">Inversión Estimada</th>
                <th className="py-3 px-4 text-center">Verificación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {currentUnverified.map((adv, idx) => {
                const mid = currency === 'usd' ? adv.spend_usd_midpoint : adv.spend_ars_midpoint;
                const min = currency === 'usd' ? adv.spend_usd_min : adv.spend_ars_min;
                const max = currency === 'usd' ? adv.spend_usd_max : adv.spend_ars_max;

                return (
                  <tr key={adv.id} className="hover:bg-gray-50 transition-colors">
                    <td className="py-3.5 px-4 text-center font-mono text-gray-400 font-bold">{idx + 1}</td>
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-gray-900">{adv.name}</div>
                      {adv.official_url && (
                        <a
                          href={adv.official_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-600 hover:underline font-mono inline-block mt-0.5"
                        >
                          Ver registro en {adv.platform === 'meta' ? 'Meta' : 'Google'} &rarr;
                        </a>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono text-xs uppercase text-gray-600">
                      {adv.platform}
                    </td>
                    <td className="py-3.5 px-4 text-center font-mono text-xs text-gray-600">
                      {new Intl.NumberFormat('es-AR').format(adv.ad_count)}
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <div className="font-bold text-gray-900 font-mono text-base">{formatMoney(mid)}</div>
                      <div className="text-xs text-gray-500 font-mono">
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
