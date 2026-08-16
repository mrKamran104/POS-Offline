import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createTestApp, setupShop, authHeaders, createCustomer } from './helpers.js';
import { normalizePhoneKey, phoneLookupVariants } from '../utils/phoneNormalize.js';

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

  it('normalizes PK phone variants to one key', () => {
    expect(normalizePhoneKey('0300-1112233')).toBe('03001112233');
    expect(normalizePhoneKey('+92 300 1112233')).toBe('03001112233');
    expect(phoneLookupVariants('03001112233')).toEqual(
      expect.arrayContaining(['03001112233', '923001112233', '3001112233'])
    );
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

  it('rejects dashed duplicate of the same phone', async () => {
    const res = await createCustomer(t.request(), token, {
      name: 'Dashed Phone Twin',
      phone: '0300-1112233',
    });
    expect(res.status).toBe(400);
  });

  it('returns paged customers with batched stats', async () => {
    const res = await t
      .request()
      .get('/api/customers?limit=50&offset=0&stats=1')
      .set(authHeaders(token));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body.total).toBeGreaterThanOrEqual(1);
    const row = res.body.items.find((c) => c.id === customer.id);
    expect(row).toBeTruthy();
    expect(typeof row.bills).toBe('number');
    expect(typeof row.openingLocked).toBe('boolean');
    expect(res.body.summary).toBeTruthy();
    expect(res.body.summary.total).toBeGreaterThanOrEqual(1);
  });

  it('loads customers by ids with stats', async () => {
    const res = await t
      .request()
      .get(`/api/customers?ids=${customer.id}&stats=1&limit=1`)
      .set(authHeaders(token));
    expect(res.status).toBe(200);
    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].id).toBe(customer.id);
    expect(typeof res.body.items[0].bills).toBe('number');
  });
});
