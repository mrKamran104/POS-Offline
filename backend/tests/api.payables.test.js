import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  createTestApp,
  setupShop,
  authHeaders,
  createProduct,
  createSupplier,
  createPurchase,
} from './helpers.js';

describe('API payables (supplier balances & payments)', () => {
  let t;
  let token;
  let product;
  let supplier;
  let unpaidPurchase;
  let paymentId;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;

    const p = await createProduct(t.request(), token, {
      name: 'Payable Item',
      sku: 'PAYITEM1',
      sellingPrice: 80,
      costPrice: 40,
      stock: 0,
    });
    expect(p.status).toBe(201);
    product = p.body;

    const s = await createSupplier(t.request(), token, { name: 'Payable Supply Co' });
    expect(s.status).toBe(201);
    supplier = s.body;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('shows unpaid purchase on supplier payable balance', async () => {
    unpaidPurchase = await createPurchase(t.request(), token, {
      supplier,
      product,
      quantity: 5,
      tradePrice: 40,
      paidAmount: 0,
    });
    expect(unpaidPurchase.status).toBe(201);
    expect(Number(unpaidPurchase.body.total)).toBe(200);
    expect(unpaidPurchase.body.status).toBe('unpaid');

    const balances = await t
      .request()
      .get('/api/payables/balances')
      .set(authHeaders(token));
    expect(balances.status).toBe(200);
    const row = balances.body.find((r) => r.supplierId === supplier.id);
    expect(row).toBeTruthy();
    expect(Number(row.balance)).toBe(200);
    expect(Number(row.purchasesUnpaid)).toBeGreaterThanOrEqual(200);
  });

  it('records a partial supplier payment and reduces balance', async () => {
    const pay = await t
      .request()
      .post('/api/payables/payments')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        amount: 50,
        method: 'cash',
        notes: 'partial pay',
      });
    expect(pay.status).toBe(201);
    expect(Number(pay.body.amount)).toBe(50);
    paymentId = pay.body.id;
    expect(paymentId).toBeTruthy();

    const balances = await t
      .request()
      .get('/api/payables/balances')
      .set(authHeaders(token));
    const row = balances.body.find((r) => r.supplierId === supplier.id);
    expect(Number(row.balance)).toBe(150);

    const ledger = await t
      .request()
      .get(`/api/payables/ledger/${supplier.id}`)
      .set(authHeaders(token));
    expect(ledger.status).toBe(200);
    expect(Number(ledger.body.balance)).toBe(150);
    expect(ledger.body.entries.some((e) => e.type === 'payment' && Number(e.credit) === 50)).toBe(
      true
    );
  });

  it('rejects payment above outstanding payable balance', async () => {
    const res = await t
      .request()
      .post('/api/payables/payments')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        amount: 9999,
        method: 'cash',
      });
    expect(res.status).toBe(400);
    expect(String(res.body.error || '')).toMatch(/exceeds|balance/i);
  });

  it('rejects payment with zero amount', async () => {
    const res = await t
      .request()
      .post('/api/payables/payments')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        amount: 0,
        method: 'cash',
      });
    expect(res.status).toBe(400);
  });

  it('deletes a payment and restores payable balance', async () => {
    const del = await t
      .request()
      .delete(`/api/payables/payments/${paymentId}`)
      .set(authHeaders(token));
    expect(del.status).toBe(200);

    const balances = await t
      .request()
      .get('/api/payables/balances')
      .set(authHeaders(token));
    const row = balances.body.find((r) => r.supplierId === supplier.id);
    expect(Number(row.balance)).toBe(200);
  });
});
