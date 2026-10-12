import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  createTestApp,
  setupShop,
  authHeaders,
  createProduct,
  createSupplier,
  createPurchase,
} from './helpers.js';

describe('API vouchers register (paged)', () => {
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
      name: 'Voucher Item',
      sku: 'VCHITEM1',
      sellingPrice: 100,
      costPrice: 50,
      stock: 0,
    });
    expect(p.status).toBe(201);
    product = p.body;

    const s = await createSupplier(t.request(), token, { name: 'Voucher Supply Co' });
    expect(s.status).toBe(201);
    supplier = s.body;

    const purchase = await createPurchase(t.request(), token, {
      supplier,
      product,
      quantity: 10,
      tradePrice: 50,
      paidAmount: 0,
    });
    expect(purchase.status).toBe(201);

    for (let i = 0; i < 3; i++) {
      const pay = await t
        .request()
        .post('/api/payables/payments')
        .set(authHeaders(token))
        .send({
          supplierId: supplier.id,
          amount: 50,
          method: 'cash',
          notes: `voucher page pay ${i}`,
        });
      expect(pay.status).toBe(201);
    }
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('returns paged items without a hard 500 ceiling shape', async () => {
    const res = await t
      .request()
      .get('/api/vouchers?limit=2&offset=0&type=payment')
      .set(authHeaders(token));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(res.body.items.length).toBeLessThanOrEqual(2);
    expect(Number(res.body.total)).toBeGreaterThanOrEqual(3);
    expect(Number(res.body.limit)).toBe(2);
    expect(Number(res.body.offset)).toBe(0);
    expect(res.body.items.every((r) => r.voucherType === 'payment')).toBe(true);
  });

  it('second page continues after offset', async () => {
    const page1 = await t
      .request()
      .get('/api/vouchers?limit=2&offset=0&type=payment')
      .set(authHeaders(token));
    const page2 = await t
      .request()
      .get('/api/vouchers?limit=2&offset=2&type=payment')
      .set(authHeaders(token));
    expect(page2.status).toBe(200);
    const ids1 = new Set(page1.body.items.map((r) => r.id));
    for (const row of page2.body.items) {
      expect(ids1.has(row.id)).toBe(false);
    }
  });
});
