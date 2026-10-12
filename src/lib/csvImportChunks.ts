/** Split a parsed CSV grid into importable text chunks (header + N data rows). */

export const CSV_IMPORT_CHUNK_SIZE = 2500;

function escapeCsvCell(value: unknown): string {
  const s = value == null ? '' : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function gridSliceToCsv(header: string[], dataRows: string[][]): string {
  const lines = [header, ...dataRows].map((row) => row.map(escapeCsvCell).join(','));
  return lines.join('\n');
}

export function countNonEmptyDataRows(grid: string[][]): number {
  if (grid.length < 2) return 0;
  let n = 0;
  for (let r = 1; r < grid.length; r += 1) {
    if (grid[r].some((c) => String(c).trim() !== '')) n += 1;
  }
  return n;
}

export type CsvImportChunk = {
  csv: string;
  /** Added to server rowNum (local row 2 → absolute 2 + offset). */
  rowNumOffset: number;
  /** Original grid start index of first data row in this chunk (1-based data area). */
  startIndex: number;
  endIndex: number;
};

/**
 * Chunk data rows (grid[1..]) into CSV payloads that reuse the original header.
 * Empty rows stay in the slice so server rowNum stays aligned with the file.
 */
export function buildCsvImportChunks(
  grid: string[][],
  chunkSize = CSV_IMPORT_CHUNK_SIZE
): CsvImportChunk[] {
  if (grid.length < 2) return [];
  const header = grid[0];
  const size = Math.max(1, Math.floor(chunkSize) || CSV_IMPORT_CHUNK_SIZE);
  const chunks: CsvImportChunk[] = [];
  for (let start = 1; start < grid.length; start += size) {
    const end = Math.min(grid.length, start + size);
    const dataRows = grid.slice(start, end);
    if (!dataRows.some((row) => row.some((c) => String(c).trim() !== ''))) continue;
    chunks.push({
      csv: gridSliceToCsv(header, dataRows),
      rowNumOffset: start - 1,
      startIndex: start,
      endIndex: end,
    });
  }
  return chunks;
}
