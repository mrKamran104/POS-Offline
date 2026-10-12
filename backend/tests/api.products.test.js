import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, setupShop, authHeaders, createProduct } from './helpers.js';

describe('API products', () => {
  let t;
  let token;
  let productId;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('lists products (empty) when authenticated', async () => {
    const res = await t.request().get('/api/products').set(authHeaders(token));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('creates a catalog product at zero stock (ignores stock in body)', async () => {
    const created = await t
      .request()
      .post('/api/products')
      .set(authHeaders(token))
      .send({
        name: 'Paracetamol 500mg',
        sku: 'PARA500',
        unit: 'Pcs',
        sellingPrice: 20,
        costPrice: 10,
        stock: 50,
        batchNo: 'B1',
        expiryDate: '2030-12-31',
        category: 'Medicine',
      });
    expect(created.status).toBe(201);
    expect(created.body.id).toBeTruthy();
    expect(created.body.sku).toBe('PARA500');
    expect(created.body.name).toBe('Paracetamol 500mg');
    expect(created.body.stock).toBe(0);
    productId = created.body.id;

    const one = await t
      .request()
      .get(`/api/products/${productId}`)
      .set(authHeaders(token));
    expect(one.status).toBe(200);
    expect(one.body.sku).toBe('PARA500');
    expect(one.body.stock).toBe(0);

    const list = await t.request().get('/api/products').set(authHeaders(token));
    expect(list.status).toBe(200);
    expect(list.body.some((p) => p.sku === 'PARA500')).toBe(true);
  });

  it('creates pack catalog then opening stock via Stock Adjust', async () => {
    const created = await t
      .request()
      .post('/api/products')
      .set(authHeaders(token))
      .send({
        name: 'Amoxil 500mg',
        sku: 'AMOX500',
        unit: 'Strip',
        unitsPerPack: 10,
        sellingPrice: 80,
        costPrice: 50,
        stock: 2,
        looseQty: 3,
        category: 'Medicine',
      });
    expect(created.status).toBe(201);
    expect(created.body.stock).toBe(0);
    expect(created.body.looseQty).toBe(0);
    expect(created.body.unitsPerPack).toBe(10);

    const adj = await t
      .request()
      .post('/api/stock-adjustments')
      .set(authHeaders(token))
      .send({
        productId: created.body.id,
        quantityDelta: 0,
        looseQtyDelta: 23, // 2 packs + 3 loose → pieces
        reason: 'opening',
        notes: 'Test opening',
        batchNo: 'B2',
        expiryDate: '2030-12-31',
      });
    expect(adj.status).toBe(201);

    const one = await t
      .request()
      .get(`/api/products/${created.body.id}`)
      .set(authHeaders(token));
    expect(one.status).toBe(200);
    expect(one.body.stock).toBe(2);
    expect(one.body.looseQty).toBe(3);

    const renamed = await t
      .request()
      .put(`/api/products/${created.body.id}`)
      .set(authHeaders(token))
      .send({ sellingPrice: 85, stock: 99 });
    expect(renamed.status).toBe(200);
    expect(renamed.body.sellingPrice).toBe(85);
    expect(renamed.body.stock).toBe(2);
    expect(renamed.body.looseQty).toBe(3);
  });

  it('updates selling price', async () => {
    const res = await t
      .request()
      .put(`/api/products/${productId}`)
      .set(authHeaders(token))
      .send({ sellingPrice: 25 });
    expect(res.status).toBe(200);
    expect(Number(res.body.sellingPrice)).toBe(25);
  });

  it('rejects duplicate SKU', async () => {
    const res = await t
      .request()
      .post('/api/products')
      .set(authHeaders(token))
      .send({
        name: 'Duplicate',
        sku: 'PARA500',
        sellingPrice: 5,
      });
    expect(res.status).toBe(400);
  });

  it('helper createProduct seeds opening via adjust', async () => {
    const seeded = await createProduct(t.request(), token, { stock: 7, name: 'Seeded' });
    expect(seeded.status).toBe(201);
    expect(seeded.body.stock).toBe(7);
  });
});

describe('API products — clear catalog (empty test shop)', () => {
  let t;
  let token;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('requires confirm CLEAR', async () => {
    const res = await t
      .request()
      .post('/api/products/clear-catalog')
      .set(authHeaders(token))
      .send({});
    expect(res.status).toBe(400);
    expect(String(res.body.error || '')).toMatch(/CLEAR/i);
  });

  it('wipes zero-stock catalog when shop has no history', async () => {
    const created = await t
      .request()
      .post('/api/products')
      .set(authHeaders(token))
      .send({
        name: 'Temp Import',
        sku: 'TMP-CLEAR-1',
        unit: 'Pcs',
        sellingPrice: 10,
      });
    expect(created.status).toBe(201);
    expect(created.body.stock).toBe(0);

    const res = await t
      .request()
      .post('/api/products/clear-catalog')
      .set(authHeaders(token))
      .send({ confirm: 'CLEAR' });
    expect(res.status).toBe(200);
    expect(res.body.deleted).toBeGreaterThanOrEqual(1);

    const list = await t.request().get('/api/products').set(authHeaders(token));
    expect(list.status).toBe(200);
    expect(list.body).toEqual([]);
  });

  it('blocks clear when products have stock', async () => {
    const seeded = await createProduct(t.request(), token, {
      name: 'Has Stock',
      sku: 'TMP-STOCK-1',
      stock: 3,
    });
    expect(seeded.status).toBe(201);

    const res = await t
      .request()
      .post('/api/products/clear-catalog')
      .set(authHeaders(token))
      .send({ confirm: 'CLEAR' });
    expect(res.status).toBe(400);
    expect(String(res.body.error || '')).toMatch(/not empty|stock/i);
  });
});
