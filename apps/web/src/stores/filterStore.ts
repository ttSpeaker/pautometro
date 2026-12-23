import { atom } from 'nanostores';

export type Currency = 'usd' | 'ars';
export type TimeWindow = '7d' | '30d' | '90d' | 'all';

export const $currency = atom<Currency>('usd');
export const $window = atom<TimeWindow>('all');

export function setCurrency(c: Currency) {
  $currency.set(c);
  if (typeof window !== 'undefined') {
    localStorage.setItem('pautometro_currency', c);
    window.dispatchEvent(
      new CustomEvent('pautometro:filter-change', {
        detail: { currency: c, window: $window.get() },
      })
    );
  }
}

export function setWindow(w: TimeWindow) {
  $window.set(w);
  if (typeof window !== 'undefined') {
    localStorage.setItem('pautometro_window', w);
    window.dispatchEvent(
      new CustomEvent('pautometro:filter-change', {
        detail: { currency: $currency.get(), window: w },
      })
    );
  }
}

export function initFilters() {
  if (typeof window === 'undefined') return;
  const savedC = localStorage.getItem('pautometro_currency') as Currency | null;
  const savedW = localStorage.getItem('pautometro_window') as TimeWindow | null;
  if (savedC === 'usd' || savedC === 'ars') {
    if ($currency.get() !== savedC) {
      $currency.set(savedC);
    }
  }
  if (savedW === '7d' || savedW === '30d' || savedW === '90d' || savedW === 'all') {
    if ($window.get() !== savedW) {
      $window.set(savedW);
    }
  }
}

if (typeof window !== 'undefined') {
  initFilters();
}

