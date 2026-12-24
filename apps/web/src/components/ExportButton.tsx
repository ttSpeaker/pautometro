import React from 'react';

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

export const ExportButton: React.FC<Props> = ({ dataset, getRows, disabled = false }) => {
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
      role="group"
      aria-label="Descargar datos"
      className="inline-flex flex-shrink-0 divide-x divide-slate-200 rounded border border-slate-200 bg-white text-[11px] font-mono font-medium text-slate-600"
    >
      {(['csv', 'json'] as const).map((format) => (
        <button
          key={format}
          type="button"
          disabled={disabled}
          onClick={() => handleExport(format)}
          aria-label={`Descargar en ${format.toUpperCase()}`}
          title={`Descargar en ${format.toUpperCase()}`}
          className="min-h-[40px] md:min-h-[28px] px-2.5 hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {format.toUpperCase()}
        </button>
      ))}
    </div>
  );
};

export default ExportButton;
