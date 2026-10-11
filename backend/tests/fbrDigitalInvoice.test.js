import { describe, it, expect } from 'vitest';
import {
  buildFbrSalePayload,
  extractFbrInvoiceNumber,
  isFbrReady,
  mergeFbrConfig,
  postFbrInvoice,
  testFbrConnection,
} from '../services/fbrDigitalInvoice.js';

describe('fbrDigitalInvoice', () => {
  it('mergeFbrConfig defaults disabled', () => {
    const cfg = mergeFbrConfig({});
    expect(cfg.enabled).toBe(false);
    expect(cfg.environment).toBe('sandbox');
  });

  it('isFbrReady requires enable + token + NTN', () => {
    expect(isFbrReady({ enabled: true, apiToken: 't', sellerNTNCNIC: '1234567' })).toBe(true);
    expect(isFbrReady({ enabled: true, apiToken: '', sellerNTNCNIC: '1234567' })).toBe(false);
    expect(isFbrReady({ enabled: false, apiToken: 't', sellerNTNCNIC: '1234567' })).toBe(false);
  });

  it('buildFbrSalePayload includes sandbox scenarioId', () => {
    const payload = buildFbrSalePayload({
      invoice: {
        invoice_number: 'INV-1',
        customer_name: 'Walk-in',
        created_at: '2026-04-01 10:00:00',
        subtotal: 1000,
        discount: 0,
        tax: 180,
        total: 1180, // exclusive: tax added on top
      },
      items: [
        {
          productName: 'Panadol',
          quantity: 2,
          sellingPrice: 500,
          total: 1000,
          tax: 180,
          discount: 0,
        },
      ],
      settings: { companyName: 'Test Pharmacy', address: 'Lahore' },
      fbr: {
        enabled: true,
        environment: 'sandbox',
        apiToken: 'tok',
        sellerNTNCNIC: '1234567',
        sellerProvince: 'Punjab',
        scenarioId: 'SN001',
        saleType: 'Goods at standard rate (default)',
        defaultHsCode: '3004.9099',
        defaultUom: 'Numbers, pieces, units',
      },
      taxRatePercent: 18,
    });
    expect(payload.invoiceType).toBe('Sale Invoice');
    expect(payload.scenarioId).toBe('SN001');
    expect(payload.sellerNTNCNIC).toBe('1234567');
    expect(payload.items).toHaveLength(1);
    expect(payload.items[0].productDescription).toBe('Panadol');
    // Exclusive: line total is already ex-tax — do not subtract tax again.
    expect(payload.items[0].valueSalesExcludingST).toBe(1000);
    expect(payload.items[0].salesTaxApplicable).toBe(180);
  });

  it('buildFbrSalePayload extracts tax from inclusive MRP totals', () => {
    const payload = buildFbrSalePayload({
      invoice: {
        invoice_number: 'INV-2',
        customer_name: 'Walk-in',
        created_at: '2026-04-01 10:00:00',
        subtotal: 1180,
        discount: 0,
        tax: 180,
        total: 1180, // inclusive: total == taxable
      },
      items: [
        {
          productName: 'Panadol',
          quantity: 1,
          sellingPrice: 1180,
          total: 1180,
          tax: 180,
          discount: 0,
        },
      ],
      settings: { companyName: 'Test Pharmacy', address: 'Lahore' },
      fbr: {
        enabled: true,
        environment: 'sandbox',
        apiToken: 'tok',
        sellerNTNCNIC: '1234567',
      },
      taxRatePercent: 18,
    });
    expect(payload.items[0].valueSalesExcludingST).toBe(1000);
    expect(payload.items[0].salesTaxApplicable).toBe(180);
  });

  it('extractFbrInvoiceNumber reads common keys', () => {
    expect(extractFbrInvoiceNumber({ invoiceNumber: 'ABC-1234567890' })).toBe('ABC-1234567890');
    expect(extractFbrInvoiceNumber({ data: { InvoiceNumber: 'XYZ-999' } })).toBe('XYZ-999');
  });

  it('postFbrInvoice skips without token', async () => {
    const result = await postFbrInvoice({
      fbr: { enabled: true, apiToken: '', sellerNTNCNIC: '1234567' },
      payload: {},
      fetchImpl: async () => {
        throw new Error('should not fetch');
      },
    });
    expect(result.skipped).toBe(true);
    expect(result.status).toBe('skipped');
  });

  it('postFbrInvoice parses success response', async () => {
    const result = await postFbrInvoice({
      fbr: {
        enabled: true,
        apiToken: 'tok',
        sellerNTNCNIC: '1234567',
        environment: 'sandbox',
      },
      payload: { invoiceType: 'Sale Invoice' },
      fetchImpl: async () =>
        new Response(JSON.stringify({ invoiceNumber: 'FBR-TEST-001' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    });
    expect(result.ok).toBe(true);
    expect(result.fbrInvoiceNumber).toBe('FBR-TEST-001');
    expect(result.status).toBe('submitted');
  });

  it('testFbrConnection rejects missing token', async () => {
    const result = await testFbrConnection({
      fbr: { apiToken: '', sellerNTNCNIC: '1234567' },
      fetchImpl: async () => {
        throw new Error('should not fetch');
      },
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/token/i);
  });

  it('testFbrConnection reports unauthorized token', async () => {
    const result = await testFbrConnection({
      fbr: { apiToken: 'bad', sellerNTNCNIC: '1234567', environment: 'sandbox' },
      fetchImpl: async () => new Response('unauthorized', { status: 401 }),
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/unauthorized|token/i);
  });

  it('testFbrConnection ok when gateway responds non-auth error', async () => {
    const result = await testFbrConnection({
      fbr: { apiToken: 'tok', sellerNTNCNIC: '1234567', environment: 'sandbox' },
      fetchImpl: async () =>
        new Response(JSON.stringify({ message: 'validation' }), { status: 400 }),
    });
    expect(result.ok).toBe(true);
    expect(result.message).toMatch(/reachable/i);
  });
});
