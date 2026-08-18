import { describe, expect, it } from 'vitest';
import { DEFAULT_PRINT_TEMPLATE } from '@/lib/print/types';
import { applyBrandPrint } from '@/lib/applyBrandPrint';

describe('applyBrandPrint', () => {
  it('leaves defaults when JWT has no print block', () => {
    const merged = applyBrandPrint(DEFAULT_PRINT_TEMPLATE, null);
    expect(merged.thermal.showEmail).toBe(DEFAULT_PRINT_TEMPLATE.thermal.showEmail);
    expect(merged.thermal.printerName).toBe(DEFAULT_PRINT_TEMPLATE.thermal.printerName);
  });

  it('overlays receipt/A4 toggles and keeps printer fields', () => {
    const merged = applyBrandPrint(DEFAULT_PRINT_TEMPLATE, {
      thermal: {
        paperWidth: '58mm',
        receiptLabel: 'BILL',
        showLogo: true,
        showAddress: false,
        showPhone: false,
        showEmail: true,
        showCustomer: false,
        showCashierLine: false,
        showPayment: false,
        showSalesman: false,
        showBatchExpiry: true,
      },
      a4: {
        invoiceTitle: 'TAX INVOICE',
        showLogo: false,
        showAddress: false,
        showPhone: true,
        showEmail: false,
        showCustomer: true,
        showPayment: false,
        showSalesman: true,
        showBatchExpiry: true,
      },
    });
    expect(merged.thermal.paperWidth).toBe('58mm');
    expect(merged.thermal.receiptLabel).toBe('BILL');
    expect(merged.thermal.showEmail).toBe(true);
    expect(merged.thermal.showCashierLine).toBe(false);
    expect(merged.a4.invoiceTitle).toBe('TAX INVOICE');
    expect(merged.a4.showLogo).toBe(false);
    expect(merged.thermal.silentPrint).toBe(DEFAULT_PRINT_TEMPLATE.thermal.silentPrint);
    expect(merged.thermal.printerName).toBe('');
  });
});
