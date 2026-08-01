import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  createTestApp,
  setupShop,
  authHeaders,
  createProduct,
  createCustomer,
  createCreditSale,
} from './helpers.js';

describe('API credit sales & collections', () => {
  let t;
  let token;
  let product;
  let customer;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;

    const p = await createProduct(t.request(), token, {
      name: 'Credit Item',
      sku: 'CRED1',
      sellingPrice: 100,
      costPrice: 40,
      stock: 20,
    });
    expect(p.status).toBe(201);
    product = p.body;

    const c = await createCustomer(t.request(), token, {
      name: 'Credit Customer',
      phone: '03005556677',
    });
    expect(c.status).toBe(201);
    customer = c.body;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('rejects credit sale without customer', async () => {
    const res = await t
      .request()
      .post('/api/invoices')
      .set(authHeaders(token))
      .send({
        customerName: 'Walk-in',
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 1,
            sellingPrice: 100,
            costPrice: 40,
            total: 100,
          },
        ],
        subtotal: 100,
        discount: 0,
        tax: 0,
        total: 100,
        paymentMethod: 'credit',
        creditAmount: 100,
      });
    expect(res.status).toBe(400);
  });

  it('creates a credit sale and shows outstanding balance', async () => {
    const sale = await createCreditSale(t.request(), token, product, customer, { quantity: 2 });
    expect(sale.status).toBe(201);
    expect(Number(sale.body.creditAmount ?? sale.body.total)).toBe(200);

    const balances = await t
      .request()
      .get('/api/credit/balances')
      .set(authHeaders(token));
    expect(balances.status).toBe(200);
    const row = balances.body.find((r) => r.customerId === customer.id);
    expect(row).toBeTruthy();
    expect(Number(row.balance)).toBe(200);
  });

  it('collects a partial credit payment', async () => {
    const pay = await t
      .request()
      .post('/api/credit/payments')
      .set(authHeaders(token))
      .send({
        customerId: customer.id,
        amount: 50,
        method: 'cash',
        notes: 'partial collect',
      });
    expect(pay.status).toBe(201);
    expect(Number(pay.body.amount)).toBe(50);

    const balances = await t
      .request()
      .get('/api/credit/balances')
      .set(authHeaders(token));
    const row = balances.body.find((r) => r.customerId === customer.id);
    expect(Number(row.balance)).toBe(150);
  });

  it('rejects payment above outstanding balance', async () => {
    const res = await t
      .request()
      .post('/api/credit/payments')
      .set(authHeaders(token))
      .send({
        customerId: customer.id,
        amount: 9999,
        method: 'cash',
      });
    expect(res.status).toBe(400);
  });

  it('returns credit ledger for customer', async () => {
    const res = await t
      .request()
      .get(`/api/credit/ledger/${customer.id}`)
      .set(authHeaders(token));
    expect(res.status).toBe(200);
    expect(res.body).toBeTruthy();
  });
});
