import { describe, it, expect } from 'vitest';
import {
  invoiceLooksInclusive,
  saleReturnGross,
} from '../reportHelpers.js';

describe('inclusive sale return totals', () => {
  it('invoiceLooksInclusive detects MRP-inclusive bills', () => {
    expect(
      invoiceLooksInclusive({ subtotal: 1180, discount: 0, tax: 180, total: 1180 })
    ).toBe(true);
    expect(
      invoiceLooksInclusive({ subtotal: 1000, discount: 0, tax: 180, total: 1180 })
    ).toBe(false);
  });

  it('saleReturnGross does not add tax again for inclusive originals', () => {
    const inv = { subtotal: 1180, discount: 0, tax: 180, total: 1180 };
    const ret = { subtotal: 590, total: 590, discount: 0 };
    // Net items 590; inclusive → refund 590 (not 590 + half tax).
    expect(saleReturnGross(null, ret, inv)).toBe(590);
  });

  it('saleReturnGross does not double-count stored tax on inclusive production rows', () => {
    // Create-return stores proportional tax even when total is inclusive (tax not added).
    const inv = { subtotal: 1180, discount: 0, tax: 180, total: 1180 };
    const ret = { subtotal: 590, discount: 0, tax: 90, total: 590 };
    expect(saleReturnGross(null, ret, inv)).toBe(590);
  });

  it('saleReturnGross uses invoice_* join fields when hint omitted (inclusive)', () => {
    const ret = {
      subtotal: 590,
      discount: 0,
      tax: 90,
      total: 590,
      invoice_subtotal: 1180,
      invoice_discount: 0,
      invoice_tax: 180,
      invoice_total: 1180,
    };
    expect(saleReturnGross(null, ret)).toBe(590);
  });

  it('saleReturnGross adds proportional tax for exclusive originals', () => {
    const inv = { subtotal: 1000, discount: 0, tax: 180, total: 1180 };
    const ret = { subtotal: 500, total: 500, discount: 0 };
    expect(saleReturnGross(null, ret, inv)).toBe(590);
  });

  it('saleReturnGross adds stored tax for exclusive production rows', () => {
    const inv = { subtotal: 1000, discount: 0, tax: 180, total: 1180 };
    const ret = { subtotal: 500, discount: 0, tax: 90, total: 590 };
    expect(saleReturnGross(null, ret, inv)).toBe(590);
  });
});
