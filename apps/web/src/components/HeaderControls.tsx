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
    <div className="flex flex-wrap items-center gap-2 sm:gap-3">
      {/* Selector de Moneda */}
      <div className="inline-flex rounded border border-gray-200 bg-gray-100 p-0.5 text-xs font-semibold tabular-nums" role="group" aria-label="Selector de Moneda">
        <button
          type="button"
          onClick={() => handleCurrencySelect('usd')}
          aria-pressed={activeCurrency === 'usd'}
          className={`px-2 py-1 rounded transition-colors ${
            activeCurrency === 'usd' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'
          }`}
          title="Dólar MEP histórico en fecha del aviso"
        >
          USD MEP
        </button>
        <button
          type="button"
          onClick={() => handleCurrencySelect('ars')}
          aria-pressed={activeCurrency === 'ars'}
          className={`px-2 py-1 rounded transition-colors ${
            activeCurrency === 'ars' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'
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
        ).map((item) => {
          const isActive = activeWindow === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleWindowSelect(item.id)}
              aria-pressed={isActive}
              className={`px-2 py-1 rounded transition-colors ${
                isActive ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-900'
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
