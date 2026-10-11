import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  createTestApp,
  setupShop,
  authHeaders,
  createProduct,
  createCashSale,
} from './helpers.js';

describe('API invoice edit (money + stock)', () => {
  let t;
  let token;
  let product;
  let invoice;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;

    const p = await createProduct(t.request(), token, {
      name: 'Edit Sale Item',
      sku: 'EDIT1',
      sellingPrice: 100,
      costPrice: 40,
      stock: 20,
    });
    expect(p.status).toBe(201);
    product = p.body;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('edits invoice qty and adjusts total + stock', async () => {
    const sale = await createCashSale(t.request(), token, product, { quantity: 2 });
    expect(sale.status).toBe(201);
    expect(Number(sale.body.total)).toBe(200);
    invoice = sale.body;

    const afterSale = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    expect(Number(afterSale.body.stock)).toBe(18);

    const line = (invoice.items || [])[0];
    const edit = await t
      .request()
      .put(`/api/invoices/${invoice.id}`)
      .set(authHeaders(token))
      .send({
        customerName: invoice.customerName || 'Walk-in Customer',
        items: [
          {
            ...line,
            productId: product.id,
            productName: product.name,
            quantity: 1,
            sellingPrice: 100,
            costPrice: 40,
            total: 100,
          },
        ],
        subtotal: 100,
        discount: 0,
        tax: 0,
        total: 100,
        paymentMethod: 'cash',
        cashAmount: 100,
      });
    expect(edit.status).toBe(200);
    expect(Number(edit.body.total)).toBe(100);

    const afterEdit = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    expect(Number(afterEdit.body.stock)).toBe(19);

    invoice = edit.body;
  });

  it('rejects edit when payment split does not cover total', async () => {
    const res = await t
      .request()
      .put(`/api/invoices/${invoice.id}`)
      .set(authHeaders(token))
      .send({
        customerName: invoice.customerName || 'Walk-in Customer',
        items: invoice.items,
        subtotal: invoice.subtotal,
        discount: invoice.discount || 0,
        tax: invoice.tax || 0,
        total: invoice.total,
        paymentMethod: 'mixed',
        cashAmount: 1,
        cardAmount: 0,
        creditAmount: 0,
      });
    expect(res.status).toBe(400);
    expect(String(res.body.error || '')).toMatch(/must equal bill total|Payment split|total/i);
  });

  it('rejects edit after a linked sale return exists', async () => {
    const line = (invoice.items || [])[0];
    const ret = await t
      .request()
      .post('/api/returns')
      .set(authHeaders(token))
      .send({
        invoiceId: invoice.id,
        items: [
          {
            productId: product.id,
            lineId: line.lineId,
            quantity: 1,
            sellingPrice: Number(line.sellingPrice) || 100,
          },
        ],
        notes: 'block edit',
      });
    expect(ret.status).toBe(201);

    const edit = await t
      .request()
      .put(`/api/invoices/${invoice.id}`)
      .set(authHeaders(token))
      .send({
        customerName: invoice.customerName || 'Walk-in Customer',
        items: invoice.items,
        subtotal: invoice.subtotal,
        discount: invoice.discount || 0,
        tax: invoice.tax || 0,
        total: invoice.total,
        paymentMethod: 'cash',
        cashAmount: invoice.total,
      });
    expect(edit.status).toBe(400);
    expect(String(edit.body.error || '')).toMatch(/return/i);
  });

  it('returns 404 for unknown invoice id', async () => {
    const res = await t
      .request()
      .put('/api/invoices/does-not-exist')
      .set(authHeaders(token))
      .send({
        customerName: 'Walk-in',
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 1,
            sellingPrice: 100,
            total: 100,
          },
        ],
        subtotal: 100,
        discount: 0,
        tax: 0,
        total: 100,
        paymentMethod: 'cash',
        cashAmount: 100,
      });
    expect(res.status).toBe(404);
  });
});
