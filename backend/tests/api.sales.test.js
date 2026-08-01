import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, setupShop, authHeaders, createProduct, createCashSale } from './helpers.js';

describe('API sales (invoice + return)', () => {
  let t;
  let token;
  let product;
  let invoice;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;

    const created = await createProduct(t.request(), token, {
      name: 'Sale Item',
      sku: 'SALE1',
      sellingPrice: 100,
      costPrice: 40,
      stock: 20,
    });
    expect(created.status).toBe(201);
    product = created.body;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('creates a cash invoice and deducts stock', async () => {
    const sale = await createCashSale(t.request(), token, product, { quantity: 2 });
    expect(sale.status).toBe(201);
    expect(sale.body.invoiceNumber || sale.body.id).toBeTruthy();
    expect(Number(sale.body.total)).toBe(200);
    invoice = sale.body;

    const refreshed = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    expect(refreshed.status).toBe(200);
    expect(Number(refreshed.body.stock)).toBe(18);
  });

  it('lists invoices including the new sale', async () => {
    const res = await t.request().get('/api/invoices').set(authHeaders(token));
    expect(res.status).toBe(200);
    const items = Array.isArray(res.body) ? res.body : res.body.items || [];
    expect(items.some((i) => i.id === invoice.id)).toBe(true);
  });

  it('creates a sale return and restores stock', async () => {
    const line = (invoice.items || [])[0];
    expect(line?.productId || line?.lineId).toBeTruthy();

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
        notes: 'test return',
      });
    expect(ret.status).toBe(201);
    expect(ret.body.id || ret.body.returnNumber).toBeTruthy();

    const refreshed = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    expect(refreshed.status).toBe(200);
    expect(Number(refreshed.body.stock)).toBe(19);
  });

  it('rejects empty invoice', async () => {
    const res = await t
      .request()
      .post('/api/invoices')
      .set(authHeaders(token))
      .send({
        customerName: 'Walk-in',
        items: [],
        subtotal: 0,
        discount: 0,
        tax: 0,
        total: 0,
        paymentMethod: 'cash',
      });
    expect(res.status).toBe(400);
  });

  it('rejects return qty above remaining', async () => {
    const line = (invoice.items || [])[0];
    const res = await t
      .request()
      .post('/api/returns')
      .set(authHeaders(token))
      .send({
        invoiceId: invoice.id,
        items: [
          {
            productId: product.id,
            lineId: line.lineId,
            quantity: 99,
            sellingPrice: Number(line.sellingPrice) || 100,
          },
        ],
      });
    expect(res.status).toBe(400);
  });
});
