import { describe, expect, it } from 'vitest';
import type { Invoice, InvoiceSettings } from '@/types/pos';
import { DEFAULT_PRINT_TEMPLATE } from '@/lib/print/types';
import { renderThermalReceiptHtml } from '@/lib/print/thermalReceipt';

const invoice: Invoice = {
  id: 'inv-1',
  invoiceNumber: 'INV-000042',
  customerName: 'Walk-in Customer',
  items: [
    {
      productId: '1',
      productName: 'Panadol 500mg',
      quantity: 2,
      costPrice: 28,
      sellingPrice: 40,
      total: 80,
      discount: 4,
      batchAllocations: [
        { batchId: 'b1', batchNo: 'B2401', expiryDate: '2026-08-15', qty: 2 },
      ],
    },
  ],
  subtotal: 80,
  discount: 4,
  tax: 0,
  total: 76,
  profit: 20,
  paymentMethod: 'cash',
  cashAmount: 100,
  createdByName: 'Ali',
  createdAt: '2026-08-18T14:48:30.000Z',
  notes: 'Take after meal',
};

const settings: InvoiceSettings = {
  id: 's1',
  companyName: 'Ali Pharmacy',
  address: 'Shop 1',
  phone: '0300',
  email: '',
  footerText: 'Goods once sold are not returnable',
  templateConfig: {
    ...DEFAULT_PRINT_TEMPLATE,
    timezone: 'Asia/Karachi',
    shopType: 'pharmacy',
    thermal: {
      ...DEFAULT_PRINT_TEMPLATE.thermal,
      showBatchExpiry: true,
      showCustomer: true,
      showCashierLine: true,
      showPayment: true,
    },
  },
};

describe('thermal receipt layout', () => {
  it('uses Invoice # with date on the same line, customer left, cashier right without a Cashier label', () => {
    const html = renderThermalReceiptHtml(invoice, settings);
    expect(html).toContain('Invoice #:');
    expect(html).toContain('INV-000042');
    expect(html).not.toContain('Receipt #');
    expect(html).toContain('Customer:');
    expect(html).toContain('Walk-in Customer');
    expect(html).toContain('>Ali<');
    expect(html).not.toContain('>Cashier<');
    expect(html).not.toContain('Salesman');
    expect(html).toContain('Remarks:');
    expect(html).toContain('Take after meal');
    expect(html).toMatch(/<span class="h">Invoice #:<\/span>/);
    expect(html).toMatch(/<span class="h">Customer:<\/span>/);
    expect(html).toMatch(/<span class="h">Remarks:<\/span>/);
  });

  it('prints FBR block when enabled and FBR invoice number is present', () => {
    const html = renderThermalReceiptHtml(
      { ...invoice, fbrInvoiceNumber: 'FBR-ABC-001', fbrStatus: 'submitted' },
      {
        ...settings,
        templateConfig: {
          ...settings.templateConfig!,
          fbr: {
            ...DEFAULT_PRINT_TEMPLATE.fbr,
            enabled: true,
            sellerNTNCNIC: '1234567',
          },
        },
      },
      null,
      { fbrQrDataUrl: 'data:image/png;base64,xx' }
    );
    expect(html).toContain('FBR Digital Invoicing');
    expect(html).toContain('NTN/CNIC:');
    expect(html).toContain('1234567');
    expect(html).toContain('FBR Invoice #:');
    expect(html).toContain('FBR-ABC-001');
    expect(html).toContain('fbr-qr');
  });

  it('adds serial, total qty, compact payment, and a dotted line above branding', () => {
    const html = renderThermalReceiptHtml(invoice, settings);
    expect(html).toContain('col-sn');
    expect(html).toContain('qty-sub');
    expect(html).toContain('Total Qty:');
    expect(html).toContain('Sub Total:');
    expect(html).toContain('pay-row');
    expect(html).toContain('Payment:');
    expect(html).toContain('Received:');
    expect(html).toContain('Change:');
    expect(html).not.toMatch(/pay-cell"><span class="h">/);
    expect(html).toMatch(/class="divider"><\/div>\s*<div class="thank">/);
    expect(html).toMatch(/class="divider"><\/div>\s*<div class="branding">/);
    expect(html).toContain('Grand Total:');
    expect(html).toMatch(/class="rule"/);
    expect(html).not.toMatch(/\.grand-total \{[^}]*border-top/);
    expect(html).not.toMatch(/\.reprint \.val \{[^}]*font-weight:\s*600/);
  });

  it('strip line shows piece qty + piece rate so Qty×Rate matches line total', () => {
    const stripInvoice: Invoice = {
      ...invoice,
      items: [
        {
          productId: '1',
          productName: 'Panadol 500mg',
          quantity: 2,
          costPrice: 28,
          sellingPrice: 40,
          total: 80,
          discount: 4,
          saleUnit: 'strip',
          unitsPerPack: 10,
        },
      ],
      subtotal: 80,
      discount: 4,
      total: 76,
    };
    const html = renderThermalReceiptHtml(stripInvoice, settings);
    // 2 strips × 10 = 20 pieces; rate 40/10 = 4.00; net 76
    expect(html).toMatch(/col-qty num">20</);
    expect(html).toMatch(/col-rate num">4\.00</);
    expect(html).toMatch(/col-amt num">76\.00</);
    expect(html).toContain('Total Qty: 20');
  });

  it('omits qty on the batch line', () => {
    const html = renderThermalReceiptHtml(invoice, settings);
    expect(html).toContain('B2401 · Exp');
    expect(html).not.toContain('×2');
  });

  it('shows Reprint (n) without advancing the stored count on preview', () => {
    const original = renderThermalReceiptHtml(invoice, settings);
    expect(original).not.toContain('Reprint (');
    const first = renderThermalReceiptHtml(invoice, settings, null, {
      reprint: true,
      reprintCount: 1,
      reprintedAt: '2026-08-18T15:20:15.000Z',
    });
    expect(first).toContain('Reprint (1)');
    expect(first.indexOf('Reprint (1)')).toBeLessThan(first.indexOf('Ali Pharmacy'));
    const again = renderThermalReceiptHtml(invoice, settings, null, {
      reprint: true,
      reprintCount: 1,
    });
    expect(again).toContain('Reprint (1)');
  });
});
