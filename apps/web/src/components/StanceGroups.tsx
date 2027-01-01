import React from 'react';
import type { ClustersData } from '@gastos/shared';
import { AccountName } from './AccountName';
import { useShowMore } from './useShowMore';

type Group = ClustersData['stance_groups'][number];
type Side = Group['for'];

interface Props {
  groups: Group[];
  currency: 'usd' | 'ars';
  pages: ReadonlySet<string>;
  formatMoney: (val: number) => string;
}

const SIDES = [
  { id: 'for', label: 'A favor', bar: 'bg-[#059669]', text: 'text-emerald-700' },
  { id: 'against', label: 'En contra', bar: 'bg-[#DC2626]', text: 'text-red-700' },
] as const;

const count = (n: number, one: string, many: string) => `${new Intl.NumberFormat('es-AR').format(n)} ${n === 1 ? one : many}`;

const SideColumn: React.FC<{ side: Side; label: string; textClass: string } & Omit<Props, 'groups'>> = ({
  side,
  label,
  textClass,
  currency,
  pages,
  formatMoney,
}) => {
  const [visible, more] = useShowMore(side.accounts, 5, ['cuenta', 'cuentas']);
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-3">
        <h5 className={`text-sm font-bold ${textClass}`}>{label}</h5>
        <span className="text-sm font-bold text-slate-900 tabular-nums whitespace-nowrap">
          {formatMoney(side[`${currency}_midpoint`])}
        </span>
      </div>
      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
        {count(side.accounts.length, 'cuenta', 'cuentas')} · {count(side.ad_count, 'aviso', 'avisos')}
        {side.ad_count > 0 && (
          <> · Rango oficial: {formatMoney(side[`${currency}_min`])} – {formatMoney(side[`${currency}_max`])}</>
        )}
      </p>
      {side.accounts.length === 0 ? (
        <p className="mt-3 border-t border-slate-100 pt-2 text-xs text-slate-500">Ninguna cuenta entre los avisos analizados.</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100 text-xs">
          {visible.map((account) => (
            <li key={account.id} className="py-2">
              <div className="flex items-baseline justify-between gap-3">
                <span className="min-w-0 break-words font-medium text-slate-800">
                  <AccountName id={account.id} name={account.name} pages={pages} />
                </span>
                <span className="whitespace-nowrap text-slate-700 tabular-nums">
                  {formatMoney(account.spend[`${currency}_midpoint`])}
                </span>
              </div>
              {account.example && (
                <p className="mt-1 leading-relaxed text-slate-500 break-words" title={account.example.model_version ? `Lectura automática: ${account.example.model_version}` : undefined}>
                  “{account.example.quote}”{' '}
                  <a href={account.example.url} target="_blank" rel="noopener noreferrer" className="whitespace-nowrap text-blue-700 hover:underline">
                    Ver aviso
                  </a>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {more && <div className="mt-2">{more}</div>}
    </div>
  );
};

const GroupCard: React.FC<{ group: Group } & Omit<Props, 'groups'>> = ({ group, ...rest }) => {
  const { currency, formatMoney } = rest;
  const total = group.for[`${currency}_midpoint`] + group.against[`${currency}_midpoint`];
  return (
    <article className="rounded border border-slate-200 bg-[#FCFCFD] p-4">
      <h4 className="text-base font-bold leading-snug text-slate-900">
        <a href={`/entidad/${group.id}`} className="hover:underline">{group.name}</a>
      </h4>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">
        Avisos sobre: {group.members.map((m) => `${m.name} (${new Intl.NumberFormat('es-AR').format(m.ad_count)})`).join(', ')}.
      </p>
      <div className="mt-3 flex h-2 gap-0.5 overflow-hidden rounded-sm bg-slate-100" aria-hidden="true">
        {SIDES.map((s) => (
          <div key={s.id} className={s.bar} style={{ width: `${total > 0 ? (group[s.id][`${currency}_midpoint`] / total) * 100 : 0}%` }} />
        ))}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
        {SIDES.map((s) => (
          <SideColumn key={s.id} side={group[s.id]} label={s.label} textClass={s.text} {...rest} />
        ))}
      </div>
      {group.neutral.ad_count > 0 && (
        <p className="mt-4 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-500 tabular-nums">
          Otras menciones sin postura clara: {count(group.neutral.ad_count, 'aviso', 'avisos')} de{' '}
          {count(group.neutral.account_count, 'cuenta', 'cuentas')}, {formatMoney(group.neutral[`${currency}_midpoint`])}. Incluye noticias pagadas.
        </p>
      )}
    </article>
  );
};

/** Cuentas fuera del catálogo a favor y en contra de cada espacio. */
export const StanceGroups: React.FC<Props> = ({ groups, ...rest }) => {
  const [visible, more] = useShowMore(groups, 3, ['espacio', 'espacios']);
  return (
    <>
      <div className="space-y-4">
        {visible.map((group) => (
          <GroupCard key={group.id} group={group} {...rest} />
        ))}
      </div>
      {more && <div className="mt-4">{more}</div>}
    </>
  );
};
