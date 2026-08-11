import { describe, expect, it } from 'vitest';
import {
  parseReportFormula,
  stockAvailableQty,
  stockRowToFormulaContext,
} from '@/lib/reportFormula';

describe('reportFormula — parseReportFormula', () => {
  it('empty matches all', () => {
    const r = parseReportFormula('  ');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.match({ qty: 0 })).toBe(true);
  });

  it('qty > 0 filters zeros', () => {
    const r = parseReportFormula('qty > 0');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.match({ qty: 5 })).toBe(true);
    expect(r.match({ qty: 0 })).toBe(false);
  });

  it('supports Crystal-style {qty} braces', () => {
    const r = parseReportFormula('{qty} > 0');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.match({ qty: 1 })).toBe(true);
  });

  it('and / or with category', () => {
    const r = parseReportFormula('qty > 0 and category = "Syrup"');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.match({ qty: 2, category: 'Syrup' })).toBe(true);
    expect(r.match({ qty: 2, category: 'Tab' })).toBe(false);
    expect(r.match({ qty: 0, category: 'Syrup' })).toBe(false);
  });

  it('contains is case-insensitive', () => {
    const r = parseReportFormula('name contains "pana"');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.match({ name: 'Panadol 500mg' })).toBe(true);
    expect(r.match({ name: 'Augmentin' })).toBe(false);
  });

  it('rejects unknown fields', () => {
    const r = parseReportFormula('foo > 1');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toMatch(/Unknown field/i);
  });

  it('boolean low = true', () => {
    const r = parseReportFormula('low = true');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.match({ low: true })).toBe(true);
    expect(r.match({ low: false })).toBe(false);
  });
});

describe('reportFormula — stock qty context', () => {
  it('qty uses pack + loose pieces', () => {
    expect(stockAvailableQty({ stock: 2, looseQty: 3, unitsPerPack: 10 })).toBe(23);
    expect(stockAvailableQty({ stock: 5, looseQty: 0, unitsPerPack: 1 })).toBe(5);
  });

  it('maps row fields for formulas', () => {
    const ctx = stockRowToFormulaContext({
      name: 'Panadol',
      sku: 'P1',
      stock: 1,
      looseQty: 2,
      unitsPerPack: 10,
      costPrice: 5,
      sellingPrice: 8,
      stockValue: 50,
      low: true,
      out: false,
      category: 'Tab',
    });
    expect(ctx.qty).toBe(12);
    expect(ctx.packs).toBe(1);
    expect(ctx.loose).toBe(2);
    expect(ctx.low).toBe(true);
    expect(ctx.category).toBe('Tab');
  });
});
