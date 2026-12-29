import React from 'react';
import type { OutsideKind } from '@gastos/shared';
import { OUTSIDE_KIND_LABELS } from '../lib/accountKinds';

interface Props {
  rows: Array<{ kind: OutsideKind; value: number; detail?: string }>;
  money: (value: number) => string;
}

const PENDING: OutsideKind[] = ['unidentified', 'unreviewed'];

/** Reparte el gasto de las cuentas fuera del catálogo según cómo se presentan. Lo que no se sabe va al final. */
export const OutsideKinds: React.FC<Props> = ({ rows, money }) => {
  const total = rows.reduce((sum, r) => sum + r.value, 0);
  if (total <= 0) return null;
  const ordered = [...rows.filter((r) => !PENDING.includes(r.kind)), ...PENDING.flatMap((kind) => rows.filter((r) => r.kind === kind))];
  const highest = Math.max(...rows.map((r) => r.value));
  return (
    <div className="mt-5 border-t border-slate-200 pt-4">
      <h3 className="text-sm font-bold text-slate-900">Qué hay en las cuentas fuera del catálogo</h3>
      <p className="mt-1 text-xs text-slate-600">
        Según cómo se presenta cada una, que no prueba quién está detrás. Revisamos las de mayor gasto en Meta y en Google.{' '}
        <a href="/metodologia#cuentas-fuera-del-catalogo" className="text-blue-700 hover:underline">Cómo lo hacemos</a>
      </p>
      <ul className="mt-3 grid gap-x-8 gap-y-2.5 sm:grid-cols-2">
        {ordered.map((r) => (
          <li key={r.kind} title={r.detail}>
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="text-slate-700">{OUTSIDE_KIND_LABELS[r.kind]}</span>
              <span className="whitespace-nowrap text-slate-500">
                <b className="text-slate-900">{money(r.value)}</b> · {Math.round((r.value / total) * 100)}%
              </span>
            </div>
            <div className="mt-1 h-1.5 bg-slate-100">
              <div className={`h-full ${PENDING.includes(r.kind) ? 'bg-slate-400' : 'bg-slate-800'}`} style={{ width: `${(r.value / highest) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
};
