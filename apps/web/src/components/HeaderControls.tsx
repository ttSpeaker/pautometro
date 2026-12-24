import React, { useEffect, useState, useRef } from 'react';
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

export const HeaderControls: React.FC = () => {
  const storeCurrency = useStore($currency);
  const storeWindow = useStore($window);

  // Estado local optimista sincronizado de inmediato al hacer clic
  const [activeWindow, setActiveWindow] = useState<TimeWindow>(storeWindow);
  const [activeCurrency, setActiveCurrency] = useState<Currency>(storeCurrency);
  const hasUserSelectedWindow = useRef(false);
  const hasUserSelectedCurrency = useRef(false);

  useEffect(() => {
    initFilters();
  }, []);

  // Sincronización post-hidratación desde el nanostore sin pisar elecciones del usuario
  useEffect(() => {
    if (!hasUserSelectedWindow.current) {
      setActiveWindow(storeWindow);
    }
  }, [storeWindow]);

  useEffect(() => {
    if (!hasUserSelectedCurrency.current) {
      setActiveCurrency(storeCurrency);
    }
  }, [storeCurrency]);

  const handleWindowSelect = (id: TimeWindow) => {
    hasUserSelectedWindow.current = true;
    setActiveWindow(id);
    setWindow(id);
  };

  const handleCurrencySelect = (c: Currency) => {
    hasUserSelectedCurrency.current = true;
    setActiveCurrency(c);
    setCurrency(c);
  };

  return (
    <div className="flex items-center justify-between w-full md:w-auto gap-2 sm:gap-3 text-xs">
      {/* Selector de Moneda */}
      <div
        className="inline-flex rounded border border-slate-200 bg-slate-100 p-0.5 font-semibold tabular-nums"
        role="group"
        aria-label="Selector de Moneda"
      >
        <button
          type="button"
          onClick={() => handleCurrencySelect('usd')}
          aria-pressed={activeCurrency === 'usd'}
          className={`min-h-[40px] px-2.5 py-1.5 rounded transition-all cursor-pointer ${
            activeCurrency === 'usd'
              ? 'bg-white text-slate-900 shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 font-medium'
          }`}
          title="Dólar MEP histórico en fecha del aviso"
        >
          USD MEP
        </button>
        <button
          type="button"
          onClick={() => handleCurrencySelect('ars')}
          aria-pressed={activeCurrency === 'ars'}
          className={`min-h-[40px] px-2.5 py-1.5 rounded transition-all cursor-pointer ${
            activeCurrency === 'ars'
              ? 'bg-white text-slate-900 shadow-xs font-bold'
              : 'text-slate-600 hover:text-slate-900 font-medium'
          }`}
          title="Pesos argentinos nominales"
        >
          ARS
        </button>
      </div>

      {/* Selector de Ventana Temporal */}
      <div
        className="inline-flex rounded border border-slate-200 bg-slate-100 p-0.5 font-semibold tabular-nums"
        role="group"
        aria-label="Ventana de tiempo"
      >
        {(
          [
            { id: '7d', label: '7d' },
            { id: '30d', label: '30d' },
            { id: '90d', label: '90d' },
            { id: 'all', label: 'Histórico' },
          ] as Array<{ id: TimeWindow; label: string }>
        ).map((item) => {
          const isActive = activeWindow === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleWindowSelect(item.id)}
              aria-pressed={isActive}
              className={`min-h-[40px] px-2.5 py-1.5 rounded transition-all cursor-pointer whitespace-nowrap ${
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
    </div>
  );
};

export default HeaderControls;
