import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, setupShop, authHeaders } from './helpers.js';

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

  it('creates and fetches a product', async () => {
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
        category: 'Medicine',
        // Pharmacy edition enables batch tracking — opening stock needs batch + expiry.
        batchNo: 'B1',
        expiryDate: '2030-12-31',
      });
    expect(created.status).toBe(201);
    expect(created.body.id).toBeTruthy();
    expect(created.body.sku).toBe('PARA500');
    expect(created.body.name).toBe('Paracetamol 500mg');
    productId = created.body.id;

    const one = await t
      .request()
      .get(`/api/products/${productId}`)
      .set(authHeaders(token));
    expect(one.status).toBe(200);
    expect(one.body.sku).toBe('PARA500');

    const list = await t.request().get('/api/products').set(authHeaders(token));
    expect(list.status).toBe(200);
    expect(list.body.some((p) => p.sku === 'PARA500')).toBe(true);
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

  it('denies product create without auth', async () => {
    const res = await t.request().post('/api/products').send({
      name: 'No Auth',
      sku: 'NOAUTH',
      sellingPrice: 1,
    });
    expect(res.status).toBe(401);
  });
});
