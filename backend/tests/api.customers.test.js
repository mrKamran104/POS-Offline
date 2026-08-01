import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, setupShop, authHeaders, createCustomer } from './helpers.js';

describe('API customers', () => {
  let t;
  let token;
  let customer;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('creates and lists a customer', async () => {
    const created = await createCustomer(t.request(), token, {
      name: 'Ali Khan',
      phone: '03001112233',
      openingBalance: 0,
    });
    expect(created.status).toBe(201);
    expect(created.body.id).toBeTruthy();
    expect(created.body.name).toBe('Ali Khan');
    customer = created.body;

    const list = await t.request().get('/api/customers').set(authHeaders(token));
    expect(list.status).toBe(200);
    expect(list.body.some((c) => c.id === customer.id)).toBe(true);
  });

  it('fetches customer by id', async () => {
    const one = await t
      .request()
      .get(`/api/customers/${customer.id}`)
      .set(authHeaders(token));
    expect(one.status).toBe(200);
    expect(one.body.phone).toBe('03001112233');
  });

  it('rejects duplicate phone', async () => {
    const res = await createCustomer(t.request(), token, {
      name: 'Other Person',
      phone: '03001112233',
    });
    expect(res.status).toBe(400);
  });

  it('rejects missing name/phone', async () => {
    const res = await t
      .request()
      .post('/api/customers')
      .set(authHeaders(token))
      .send({ name: 'No Phone' });
    expect(res.status).toBe(400);
  });

  it('updates customer name', async () => {
    const res = await t
      .request()
      .put(`/api/customers/${customer.id}`)
      .set(authHeaders(token))
      .send({ name: 'Ali Updated', phone: '03001112233' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Ali Updated');
  });
});
