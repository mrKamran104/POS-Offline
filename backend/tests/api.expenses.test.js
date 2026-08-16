import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, setupShop, authHeaders } from './helpers.js';

describe('API expenses', () => {
  let t;
  let token;
  let expenseId;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('rejects zero amount', async () => {
    const res = await t
      .request()
      .post('/api/expenses')
      .set(authHeaders(token))
      .send({
        category: 'utilities',
        description: 'Bad',
        amount: 0,
        method: 'cash',
      });
    expect(res.status).toBe(400);
  });

  it('creates and lists an expense', async () => {
    const created = await t
      .request()
      .post('/api/expenses')
      .set(authHeaders(token))
      .send({
        category: 'utilities',
        description: 'Electricity bill',
        amount: 1500,
        method: 'cash',
        notes: 'test expense',
      });
    expect(created.status).toBe(201);
    expect(created.body.id || created.body.expenseNumber).toBeTruthy();
    expect(Number(created.body.amount)).toBe(1500);
    expenseId = created.body.id;

    const list = await t.request().get('/api/expenses').set(authHeaders(token));
    expect(list.status).toBe(200);
    const items = Array.isArray(list.body) ? list.body : list.body.rows || list.body.items || [];
    expect(items.some((e) => e.id === expenseId)).toBe(true);
  });

  it('pages and searches expenses', async () => {
    const created = await t
      .request()
      .post('/api/expenses')
      .set(authHeaders(token))
      .send({
        category: 'rent',
        description: 'Shop rent July',
        amount: 2000,
        method: 'bank',
      });
    expect(created.status).toBe(201);

    const paged = await t
      .request()
      .get('/api/expenses?paged=1&limit=1&offset=0')
      .set(authHeaders(token));
    expect(paged.status).toBe(200);
    expect(paged.body.rows.length).toBe(1);
    expect(Number(paged.body.total)).toBeGreaterThanOrEqual(1);
    expect(paged.body.totals?.count).toBe(paged.body.total);

    const found = await t
      .request()
      .get('/api/expenses?q=shop%20rent&paged=1&limit=50&offset=0')
      .set(authHeaders(token));
    expect(found.status).toBe(200);
    expect(found.body.rows.some((e) => e.id === created.body.id)).toBe(true);

    const missed = await t
      .request()
      .get('/api/expenses?q=zzz-no-match&paged=1&limit=50&offset=0')
      .set(authHeaders(token));
    expect(missed.status).toBe(200);
    expect(missed.body.rows.length).toBe(0);
    expect(Number(missed.body.total)).toBe(0);
  });

  it('deletes an expense', async () => {
    const res = await t
      .request()
      .delete(`/api/expenses/${expenseId}`)
      .set(authHeaders(token));
    expect(res.status).toBe(200);

    const list = await t.request().get('/api/expenses').set(authHeaders(token));
    const items = Array.isArray(list.body) ? list.body : list.body.rows || list.body.items || [];
    expect(items.some((e) => e.id === expenseId)).toBe(false);
  });
});
