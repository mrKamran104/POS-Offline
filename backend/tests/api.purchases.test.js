import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  createTestApp,
  setupShop,
  authHeaders,
  createProduct,
  createSupplier,
  createPurchase,
} from './helpers.js';

describe('API purchases & suppliers', () => {
  let t;
  let token;
  let product;
  let supplier;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;

    const p = await createProduct(t.request(), token, {
      name: 'Purchase Item',
      sku: 'PURITEM1',
      sellingPrice: 80,
      costPrice: 40,
      stock: 10,
    });
    expect(p.status).toBe(201);
    product = p.body;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('creates a supplier', async () => {
    const res = await createSupplier(t.request(), token, {
      name: 'MediSupply Co',
      phone: '03009998877',
    });
    expect(res.status).toBe(201);
    expect(res.body.id).toBeTruthy();
    expect(res.body.name).toBe('MediSupply Co');
    supplier = res.body;

    const list = await t.request().get('/api/suppliers').set(authHeaders(token));
    expect(list.status).toBe(200);
    expect(list.body.some((s) => s.id === supplier.id)).toBe(true);
  });

  it('rejects purchase with no items', async () => {
    const res = await t
      .request()
      .post('/api/purchases')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        supplierName: supplier.name,
        items: [],
        paidAmount: 0,
      });
    expect(res.status).toBe(400);
  });

  it('creates a paid purchase and increases stock', async () => {
    const purchase = await createPurchase(t.request(), token, {
      supplier,
      product,
      quantity: 5,
      tradePrice: 40,
    });
    expect(purchase.status).toBe(201);
    expect(purchase.body.id || purchase.body.purchaseNumber).toBeTruthy();
    expect(Number(purchase.body.total)).toBe(200);

    const refreshed = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    expect(refreshed.status).toBe(200);
    expect(Number(refreshed.body.stock)).toBe(15);
  });

  it('lists purchases including the new one', async () => {
    const res = await t.request().get('/api/purchases').set(authHeaders(token));
    expect(res.status).toBe(200);
    const items = Array.isArray(res.body) ? res.body : res.body.items || [];
    expect(items.length).toBeGreaterThanOrEqual(1);
    expect(items.some((p) => Number(p.total) === 200)).toBe(true);
  });
});
