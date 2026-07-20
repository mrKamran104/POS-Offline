/** Client-side CSV download helpers (UTF-8 BOM for Excel). */

export type CsvColumn = {
  key: string;
  label: string;
};

function escapeCsvCell(value: unknown): string {
  const s = value == null ? '' : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function rowsToCsv(
  columns: CsvColumn[],
  rows: Record<string, string | number | null | undefined>[]
): string {
  const header = columns.map((c) => escapeCsvCell(c.label)).join(',');
  const lines = rows.map((row) =>
    columns.map((c) => escapeCsvCell(row[c.key])).join(',')
  );
  return '\uFEFF' + [header, ...lines].join('\n');
}

export function downloadCsv(
  filename: string,
  columns: CsvColumn[],
  rows: Record<string, string | number | null | undefined>[]
): number {
  const csv = rowsToCsv(columns, rows);
  const blob = new Blob([csv], { type: 'text/csv; charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  return rows.length;
}

export function todayCsvStamp(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
