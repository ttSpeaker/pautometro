import React, { useEffect } from 'react';
import { useStore } from '@nanostores/react';
import { $currency, $window, setCurrency, setWindow, initFilters, type TimeWindow } from '../stores/filterStore';

export const HeaderControls: React.FC = () => {
  const currency = useStore($currency);
  const windowFilter = useStore($window);

  useEffect(() => {
    initFilters();
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      {/* Selector de Moneda */}
      <div className="inline-flex rounded border border-gray-200 bg-gray-100 p-0.5 text-xs font-semibold tabular-nums" role="group" aria-label="Selector de Moneda">
        <button
          type="button"
          onClick={() => setCurrency('usd')}
          className={`px-2 py-1 rounded transition-colors ${
            currency === 'usd' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'
          }`}
          title="Dólar MEP histórico en fecha del aviso"
        >
          USD MEP
        </button>
        <button
          type="button"
          onClick={() => setCurrency('ars')}
          className={`px-2 py-1 rounded transition-colors ${
            currency === 'ars' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'
          }`}
          title="Pesos argentinos nominales"
        >
          ARS
        </button>
      </div>

      {/* Selector de Ventana Temporal */}
      <div className="inline-flex rounded border border-gray-200 bg-gray-100 p-0.5 text-xs font-semibold tabular-nums" role="group" aria-label="Ventana de tiempo">
        {(
          [
            { id: '7d', label: '7d' },
            { id: '30d', label: '30d' },
            { id: '90d', label: '90d' },
            { id: 'all', label: 'Histórico' },
          ] as Array<{ id: TimeWindow; label: string }>
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setWindow(item.id)}
            className={`px-2 py-1 rounded transition-colors ${
              windowFilter === item.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
};
