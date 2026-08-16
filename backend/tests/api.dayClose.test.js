import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, setupShop, authHeaders, createProduct, createCashSale } from './helpers.js';

describe('API day close', () => {
  let t;
  let token;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;

    const product = await createProduct(t.request(), token, {
      sku: 'DC1',
      sellingPrice: 50,
      costPrice: 20,
      stock: 10,
    });
    expect(product.status).toBe(201);
    const sale = await createCashSale(t.request(), token, product.body, { quantity: 1 });
    expect(sale.status).toBe(201);
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('returns day-close summary with sales', async () => {
    const res = await t
      .request()
      .get('/api/day-close/summary')
      .set(authHeaders(token));
    expect(res.status).toBe(200);
    expect(res.body.businessDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(Number(res.body.invoiceCount)).toBeGreaterThanOrEqual(1);
    expect(Number(res.body.salesTotal)).toBeGreaterThanOrEqual(50);
    expect(res.body.closed).toBeNull();
  });

  it('closes the business day', async () => {
    const summary = await t
      .request()
      .get('/api/day-close/summary')
      .set(authHeaders(token));
    const businessDate = summary.body.businessDate;

    const closed = await t
      .request()
      .post('/api/day-closes')
      .set(authHeaders(token))
      .send({
        businessDate,
        openingCash: 0,
        closingCash: Number(summary.body.estimatedCash) || 50,
        notes: 'test close',
      });
    expect(closed.status).toBe(201);
    expect(closed.body.businessDate).toBe(businessDate);

    const again = await t
      .request()
      .get('/api/day-close/summary')
      .query({ date: businessDate })
      .set(authHeaders(token));
    expect(again.status).toBe(200);
    expect(again.body.closed?.businessDate).toBe(businessDate);
  });

  it('rejects double-close', async () => {
    const summary = await t
      .request()
      .get('/api/day-close/summary')
      .set(authHeaders(token));
    const businessDate = summary.body.businessDate;

    const res = await t
      .request()
      .post('/api/day-closes')
      .set(authHeaders(token))
      .send({ businessDate, openingCash: 0, closingCash: 0 });
    expect(res.status).toBe(400);
  });

  it('reopens a closed day', async () => {
    const list = await t.request().get('/api/day-closes').set(authHeaders(token));
    expect(list.status).toBe(200);
    expect(list.body.length).toBeGreaterThanOrEqual(1);

    const paged = await t
      .request()
      .get('/api/day-closes')
      .query({ limit: 50, offset: 0 })
      .set(authHeaders(token));
    expect(paged.status).toBe(200);
    expect(Array.isArray(paged.body.items)).toBe(true);
    expect(paged.body.total).toBeGreaterThanOrEqual(1);

    const id = list.body[0].id;

    const reopened = await t
      .request()
      .delete(`/api/day-closes/${id}`)
      .set(authHeaders(token));
    expect(reopened.status).toBe(200);

    const summary = await t
      .request()
      .get('/api/day-close/summary')
      .set(authHeaders(token));
    expect(summary.body.closed).toBeNull();
  });
});
