import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createFbrSubmitSale } from '../services/fbrSubmitSale.js';

function makePrisma() {
  const store = new Map();
  return {
    store,
    invoices: {
      update: vi.fn(async ({ where, data }) => {
        const prev = store.get(where.id) || { id: where.id };
        const next = { ...prev, ...data };
        store.set(where.id, next);
        return next;
      }),
      findUnique: vi.fn(async ({ where }) => store.get(where.id) || null),
    },
  };
}

describe('createFbrSubmitSale', () => {
  let prisma;
  let getTemplateConfig;
  let getInvoiceSettings;

  beforeEach(() => {
    prisma = makePrisma();
    prisma.store.set('inv-1', {
      id: 'inv-1',
      invoice_number: 'INV-1',
      customer_name: 'Walk-in',
      created_at: '2026-04-01 10:00:00',
      subtotal: 1000,
      discount: 0,
      tax: 180,
      items: JSON.stringify([
        {
          productName: 'Panadol',
          quantity: 2,
          sellingPrice: 500,
          total: 1000,
          tax: 180,
          discount: 0,
        },
      ]),
    });
    getTemplateConfig = vi.fn();
    getInvoiceSettings = vi.fn(async () => ({ company_name: 'Test Shop', address: 'Lahore' }));
  });

  it('marks skipped when FBR disabled', async () => {
    getTemplateConfig.mockResolvedValue({ fbr: { enabled: false }, taxRatePercent: 18 });
    const { submitInvoiceToFbr } = createFbrSubmitSale({
      prisma,
      getTemplateConfig,
      getInvoiceSettings,
    });

    const out = await submitInvoiceToFbr(prisma.store.get('inv-1'));
    expect(out.fbr.status).toBe('skipped');
    expect(out.invoice.fbr_status).toBe('skipped');
    expect(prisma.invoices.update).toHaveBeenCalled();
  });

  it('marks pending when enabled but token/NTN incomplete', async () => {
    getTemplateConfig.mockResolvedValue({
      fbr: { enabled: true, apiToken: '', sellerNTNCNIC: '' },
      taxRatePercent: 18,
    });
    const { submitInvoiceToFbr } = createFbrSubmitSale({
      prisma,
      getTemplateConfig,
      getInvoiceSettings,
    });

    const out = await submitInvoiceToFbr(prisma.store.get('inv-1'));
    expect(out.fbr.status).toBe('pending');
    expect(out.invoice.fbr_status).toBe('pending');
    expect(String(out.invoice.fbr_last_error || '')).toMatch(/token|NTN/i);
  });

  it('marks submitted on successful FBR post', async () => {
    getTemplateConfig.mockResolvedValue({
      fbr: {
        enabled: true,
        apiToken: 'tok',
        sellerNTNCNIC: '1234567',
        environment: 'sandbox',
        scenarioId: 'SN001',
      },
      taxRatePercent: 18,
    });

    const fetchImpl = vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ invoiceNumber: 'FBR-OK-99' }),
    }));

    // Inject fetch via postFbrInvoice by stubbing global fetch for this call path
    const prevFetch = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    try {
      const { submitInvoiceToFbr } = createFbrSubmitSale({
        prisma,
        getTemplateConfig,
        getInvoiceSettings,
      });
      const out = await submitInvoiceToFbr(prisma.store.get('inv-1'));
      expect(out.fbr.ok).toBe(true);
      expect(out.invoice.fbr_status).toBe('submitted');
      expect(out.invoice.fbr_invoice_number).toBe('FBR-OK-99');
      expect(fetchImpl).toHaveBeenCalled();
    } finally {
      globalThis.fetch = prevFetch;
    }
  });

  it('marks failed when FBR API errors (sale row kept)', async () => {
    getTemplateConfig.mockResolvedValue({
      fbr: {
        enabled: true,
        apiToken: 'tok',
        sellerNTNCNIC: '1234567',
        environment: 'sandbox',
      },
      taxRatePercent: 18,
    });

    const prevFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async () => ({
      ok: false,
      status: 502,
      text: async () => JSON.stringify({ message: 'gateway down' }),
    }));
    try {
      const { submitInvoiceToFbr } = createFbrSubmitSale({
        prisma,
        getTemplateConfig,
        getInvoiceSettings,
      });
      const out = await submitInvoiceToFbr(prisma.store.get('inv-1'));
      expect(out.invoice.fbr_status).toBe('failed');
      expect(String(out.invoice.fbr_last_error || '')).toMatch(/gateway/i);
      expect(prisma.store.has('inv-1')).toBe(true);
    } finally {
      globalThis.fetch = prevFetch;
    }
  });
});
