import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, setupShop, authHeaders, createProduct } from './helpers.js';

describe('API held bills', () => {
  let t;
  let token;
  let product;
  let heldId;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;

    const p = await createProduct(t.request(), token, {
      name: 'Hold Item',
      sku: 'HOLD1',
      sellingPrice: 60,
      costPrice: 30,
      stock: 10,
    });
    expect(p.status).toBe(201);
    product = p.body;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('rejects empty held bill', async () => {
    const res = await t
      .request()
      .post('/api/held-bills')
      .set(authHeaders(token))
      .send({ items: [], subtotal: 0 });
    expect(res.status).toBe(400);
  });

  it('holds a bill and lists it', async () => {
    const created = await t
      .request()
      .post('/api/held-bills')
      .set(authHeaders(token))
      .send({
        label: 'Counter 1',
        customerName: 'Walk-in Customer',
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 2,
            sellingPrice: 60,
            total: 120,
          },
        ],
        subtotal: 120,
        discount: 0,
      });
    expect(created.status).toBe(201);
    expect(created.body.id).toBeTruthy();
    heldId = created.body.id;

    const list = await t.request().get('/api/held-bills').set(authHeaders(token));
    expect(list.status).toBe(200);
    expect(list.body.some((b) => b.id === heldId)).toBe(true);
  });

  it('deletes a held bill', async () => {
    const res = await t
      .request()
      .delete(`/api/held-bills/${heldId}`)
      .set(authHeaders(token));
    expect(res.status).toBe(200);

    const list = await t.request().get('/api/held-bills').set(authHeaders(token));
    expect(list.body.some((b) => b.id === heldId)).toBe(false);
  });
});
