import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  createTestApp,
  setupShop,
  authHeaders,
  createProduct,
  createCashSale,
} from './helpers.js';

/**
 * Dual-till races: two clients hit the same Node API (main PC) concurrently.
 * Extra tills never open SQLite themselves — races are HTTP-parallel stock writes.
 */
describe('API dual-till stock races', () => {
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

  it('two concurrent sales for the last unit: one wins, stock never goes negative', async () => {
    const created = await createProduct(t.request(), token, {
      name: 'Last Unit Race',
      sku: 'RACE1',
      sellingPrice: 100,
      costPrice: 40,
      stock: 1,
    });
    expect(created.status).toBe(201);
    const product = created.body;

    const [a, b] = await Promise.all([
      createCashSale(t.request(), token, product, { quantity: 1 }),
      createCashSale(t.request(), token, product, { quantity: 1 }),
    ]);

    const statuses = [a.status, b.status].sort();
    expect(statuses).toEqual([201, 400]);
    const failed = a.status === 400 ? a : b;
    expect(String(failed.body.error || '')).toMatch(/insufficient[\s\w-]*stock/i);

    const refreshed = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    expect(refreshed.status).toBe(200);
    expect(Number(refreshed.body.stock)).toBe(0);

    const invoices = await t.request().get('/api/invoices?paged=1&limit=50').set(authHeaders(token));
    expect(invoices.status).toBe(200);
    const items = invoices.body.items || invoices.body;
    const soldQty = (Array.isArray(items) ? items : [])
      .filter((inv) => (inv.items || []).some((line) => line.productId === product.id))
      .reduce(
        (sum, inv) =>
          sum +
          (inv.items || [])
            .filter((line) => line.productId === product.id)
            .reduce((s, line) => s + (Number(line.quantity) || 0), 0),
        0
      );
    expect(soldQty).toBe(1);
  });

  it('two concurrent oversells against limited stock leave a non-negative remainder', async () => {
    const created = await createProduct(t.request(), token, {
      name: 'Oversell Race',
      sku: 'RACE2',
      sellingPrice: 50,
      costPrice: 20,
      stock: 3,
    });
    expect(created.status).toBe(201);
    const product = created.body;

    // Each till tries to sell 2 — together 4 > 3 available.
    const [a, b] = await Promise.all([
      createCashSale(t.request(), token, product, { quantity: 2 }),
      createCashSale(t.request(), token, product, { quantity: 2 }),
    ]);

    const okCount = [a, b].filter((r) => r.status === 201).length;
    const failCount = [a, b].filter((r) => r.status === 400).length;
    expect(okCount).toBe(1);
    expect(failCount).toBe(1);

    const refreshed = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    expect(Number(refreshed.body.stock)).toBe(1);
    expect(Number(refreshed.body.stock)).toBeGreaterThanOrEqual(0);
  });

  it('many parallel last-unit contests never produce negative stock', async () => {
    const created = await createProduct(t.request(), token, {
      name: 'Burst Race',
      sku: 'RACE3',
      sellingPrice: 25,
      costPrice: 10,
      stock: 2,
    });
    expect(created.status).toBe(201);
    const product = created.body;

    const results = await Promise.all(
      Array.from({ length: 6 }, () => createCashSale(t.request(), token, product, { quantity: 1 }))
    );

    const wins = results.filter((r) => r.status === 201);
    const losses = results.filter((r) => r.status === 400);
    expect(wins.length).toBe(2);
    expect(losses.length).toBe(4);
    expect(
      losses.every((r) => /insufficient[\s\w-]*stock/i.test(String(r.body.error || '')))
    ).toBe(true);

    const refreshed = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    expect(Number(refreshed.body.stock)).toBe(0);
  });
});
