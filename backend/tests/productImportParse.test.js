import { describe, it, expect } from 'vitest';
import { rowsFromCsvText } from '../services/productImport.js';

describe('productImport CSV parse', () => {
  it('strips BOM, decodes HTML entities, and drops junk barcodes', () => {
    const csv =
      '\uFEFFName,SKU,Barcode,Barcode Alt,Manufacturer,Retail / MRP\n' +
      'Panadol &amp; Co,SKU1,000,134853,GSK &amp; Co,25\n' +
      'Brufen,SKU2,1234567890123,134853,Abbott,65\n';
    const { rows } = rowsFromCsvText(csv);
    expect(rows).toHaveLength(2);
    expect(rows[0].name).toBe('Panadol & Co');
    expect(rows[0].company).toBe('GSK & Co');
    expect(rows[0].barcode).toBe(''); // junk 000 cleared
    expect(rows[0].barcodeAlt).toBe('134853');
    expect(rows[1].barcode).toBe('1234567890123');
  });

  it('maps Pieces per Pack header', () => {
    const csv = 'Name,SKU,Pieces per Pack,Unit,Retail / MRP\nTab A,A1,10,Strip,20\n';
    const { rows } = rowsFromCsvText(csv);
    expect(rows[0].unitsPerPack).toBe(10);
  });
});
