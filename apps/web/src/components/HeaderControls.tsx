import React, { useEffect } from 'react';
import { useStore } from '@nanostores/react';
import {
  $currency,
  $window,
  setCurrency,
  setWindow,
  initFilters,
  type TimeWindow,
  type Currency,
} from '../stores/filterStore';

export interface HeaderControlsProps {
  showWindowControls?: boolean;
}

export const HeaderControls: React.FC<HeaderControlsProps> = ({
  showWindowControls = true,
}) => {
  const currency = useStore($currency, { ssr: 'initial' });
  const activeWindow = useStore($window, { ssr: 'initial' });

  useEffect(() => {
    initFilters();
  }, []);

  const handleWindowSelect = (id: TimeWindow) => {
    setWindow(id);
  };

  const handleCurrencySelect = (c: Currency) => {
    setCurrency(c);
  };

  return (
    <div className="flex items-center justify-between w-full md:w-auto gap-2 sm:gap-3 text-xs">
      {/* Moneda */}
      <div
        className="inline-flex rounded border border-slate-200 bg-slate-100 p-0.5 font-semibold tabular-nums"
        role="group"
        aria-label="Moneda"
      >
        <button
          type="button"
          onClick={() => handleCurrencySelect('usd')}
          aria-pressed={currency === 'usd'}
          className={`min-h-[40px] px-2 sm:px-2.5 py-1.5 whitespace-nowrap rounded transition-all cursor-pointer ${
            currency === 'usd'
              ? 'bg-white text-slate-900 shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 font-medium'
          }`}
          title="Dólar MEP histórico en fecha del aviso"
        >
          USD
        </button>
        <button
          type="button"
          onClick={() => handleCurrencySelect('ars')}
          aria-pressed={currency === 'ars'}
          className={`min-h-[40px] px-2 sm:px-2.5 py-1.5 whitespace-nowrap rounded transition-all cursor-pointer ${
            currency === 'ars'
              ? 'bg-white text-slate-900 shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 font-medium'
          }`}
          title="Pesos argentinos nominales"
        >
          ARS
        </button>
      </div>

      {/* Selector de Ventana Temporal (Oculto en /clusters y /metodologia) */}
      {showWindowControls && (
        <div
          className="inline-flex rounded border border-slate-200 bg-slate-100 p-0.5 font-semibold tabular-nums"
          role="group"
          aria-label="Ventana de tiempo"
        >
          {(
            [
              { id: '7d', label: '7 días' },
              { id: '30d', label: '30 días' },
              { id: '90d', label: '90 días' },
              { id: 'all', label: 'Todo' },
            ] as Array<{ id: TimeWindow; label: string }>
          ).map((item) => {
            const isActive = activeWindow === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleWindowSelect(item.id)}
                aria-pressed={isActive}
                className={`min-h-[40px] px-2 sm:px-2.5 py-1.5 whitespace-nowrap rounded transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-white text-slate-900 shadow-xs font-bold'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default HeaderControls;
