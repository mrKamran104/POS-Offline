import { describe, expect, it } from 'vitest';
import {
  buildCsvImportChunks,
  countNonEmptyDataRows,
  gridSliceToCsv,
} from './csvImportChunks';

describe('csvImportChunks', () => {
  it('counts non-empty data rows', () => {
    const grid = [
      ['Name', 'SKU'],
      ['A', '1'],
      ['', ''],
      ['B', '2'],
    ];
    expect(countNonEmptyDataRows(grid)).toBe(2);
  });

  it('builds chunks with header and rowNumOffset', () => {
    const header = ['Name', 'SKU'];
    const grid = [header, ...Array.from({ length: 5 }, (_, i) => [`Item ${i + 1}`, `S${i + 1}`])];
    const chunks = buildCsvImportChunks(grid, 2);
    expect(chunks).toHaveLength(3);
    expect(chunks[0].rowNumOffset).toBe(0);
    expect(chunks[1].rowNumOffset).toBe(2);
    expect(chunks[2].rowNumOffset).toBe(4);
    expect(chunks[0].csv.split('\n')[0]).toBe('Name,SKU');
    expect(chunks[0].csv.split('\n')).toHaveLength(3); // header + 2
  });

  it('escapes commas in cells', () => {
    expect(gridSliceToCsv(['Name'], [['A, B']])).toBe('Name\n"A, B"');
  });
});
