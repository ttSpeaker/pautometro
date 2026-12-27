import React, { useState } from 'react';

export type ExportValue = string | number | boolean | null | undefined;
export type ExportRow = Record<string, ExportValue>;

interface Props {
  /** Nombre del conjunto de datos; forma parte del nombre de archivo. */
  dataset: string;
  /** Se evalúa recién al descargar, para no armar las filas en cada render. */
  getRows: () => ExportRow[];
  disabled?: boolean;
}

function escapeCsvValue(value: ExportValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') return String(value);
  // Los textos provienen de anunciantes: se neutraliza lo que Excel interpretaría como fórmula.
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function toCsv(rows: ExportRow[]): string {
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const lines = [headers, ...rows.map((row) => headers.map((h) => row[h]))];
  return '\uFEFF' + lines.map((line) => line.map(escapeCsvValue).join(',')).join('\r\n');
}

function downloadFile(content: string, mimeType: string, fileName: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const FORMATS = [
  { id: 'csv', label: 'Planilla para Excel (CSV)' },
  { id: 'json', label: 'Datos para programar (JSON)' },
] as const;

export const ExportButton: React.FC<Props> = ({ dataset, getRows, disabled = false }) => {
  const [open, setOpen] = useState(false);
  const handleExport = (format: 'csv' | 'json') => {
    const rows = getRows();
    // en-CA produce YYYY-MM-DD
    const date = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Argentina/Buenos_Aires',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const fileName = `pautometro-${dataset}-${date}.${format}`;

    if (format === 'csv') {
      downloadFile(toCsv(rows), 'text/csv;charset=utf-8', fileName);
    } else {
      downloadFile(JSON.stringify(rows, null, 2), 'application/json;charset=utf-8', fileName);
    }
  };

  return (
    <div
      className="relative inline-block flex-shrink-0"
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}
    >
      <button
        type="button"
        disabled={disabled}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex min-h-[40px] md:min-h-[32px] items-center gap-1.5 rounded border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:border-slate-400 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
      >
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
          <path d="M8 2v8M4.5 7 8 10.5 11.5 7M2.5 13.5h11" />
        </svg>
        Descargar datos
      </button>
      {open && (
        <div className="absolute left-0 sm:left-auto sm:right-0 z-20 mt-1 w-52 rounded border border-slate-300 bg-white py-1 text-xs">
          {FORMATS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                handleExport(id);
                setOpen(false);
              }}
              className="block min-h-[40px] w-full px-3 text-left text-slate-700 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default ExportButton;
