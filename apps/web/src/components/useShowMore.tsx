import React, { useState } from 'react';

/** Recorta una lista larga y devuelve el botón que muestra el resto. */
export function useShowMore<T>(items: T[], initial: number, [one, many]: [singular: string, plural: string]): [T[], React.ReactNode] {
  const [open, setOpen] = useState(false);
  if (items.length <= initial) return [items, null];
  return [
    open ? items : items.slice(0, initial),
    <button
      key="show-more"
      type="button"
      aria-expanded={open}
      onClick={() => setOpen((prev) => !prev)}
      className="min-h-[40px] w-full rounded border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-slate-400 hover:text-slate-900 cursor-pointer"
    >
      {open ? 'Mostrar menos' : `Ver ${items.length - initial} ${items.length - initial === 1 ? one : many} más`}
    </button>,
  ];
}
