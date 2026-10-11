import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  createTestApp,
  setupShop,
  authHeaders,
  createProduct,
  createSupplier,
  createPurchase,
} from './helpers.js';

describe('API purchase returns (stock + payable credit)', () => {
  let t;
  let token;
  let product;
  let supplier;
  let purchase;
  let returnId;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;

    const p = await createProduct(t.request(), token, {
      name: 'Returnable Stock',
      sku: 'PRTITEM1',
      sellingPrice: 90,
      costPrice: 50,
      stock: 0,
    });
    expect(p.status).toBe(201);
    product = p.body;

    const s = await createSupplier(t.request(), token, { name: 'Return Supplier' });
    expect(s.status).toBe(201);
    supplier = s.body;

    purchase = await createPurchase(t.request(), token, {
      supplier,
      product,
      quantity: 10,
      tradePrice: 50,
      paidAmount: 0,
    });
    expect(purchase.status).toBe(201);
    expect(Number(purchase.body.total)).toBe(500);
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('rejects purchase return without a purchase bill', async () => {
    const res = await t
      .request()
      .post('/api/purchase-returns')
      .set(authHeaders(token))
      .send({
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 1,
            tradePrice: 50,
          },
        ],
      });
    expect(res.status).toBe(400);
    expect(String(res.body.error || '')).toMatch(/purchase bill|standalone/i);
  });

  it('creates a purchase return, reduces stock, and credits payables', async () => {
    const beforeStock = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    expect(beforeStock.status).toBe(200);
    expect(Number(beforeStock.body.stock)).toBe(10);

    const beforeBal = await t
      .request()
      .get('/api/payables/balances')
      .set(authHeaders(token));
    const beforeRow = beforeBal.body.find((r) => r.supplierId === supplier.id);
    expect(Number(beforeRow?.balance)).toBe(500);

    const line = (purchase.body.items || [])[0];
    const ret = await t
      .request()
      .post('/api/purchase-returns')
      .set(authHeaders(token))
      .send({
        purchaseId: purchase.body.id,
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 2,
            batchId: line?.batchId,
            batchNo: line?.batchNo || 'PUR1',
            tradePrice: 50,
          },
        ],
        notes: 'partial return',
      });
    expect(ret.status).toBe(201);
    expect(ret.body.id || ret.body.returnNumber).toBeTruthy();
    expect(Number(ret.body.total)).toBe(100);
    returnId = ret.body.id;

    const afterStock = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    expect(Number(afterStock.body.stock)).toBe(8);

    const afterBal = await t
      .request()
      .get('/api/payables/balances')
      .set(authHeaders(token));
    const afterRow = afterBal.body.find((r) => r.supplierId === supplier.id);
    expect(Number(afterRow.balance)).toBe(400);
    expect(Number(afterRow.returns)).toBeGreaterThanOrEqual(100);

    const refreshedPurchase = await t
      .request()
      .get(`/api/purchases/${purchase.body.id}`)
      .set(authHeaders(token));
    expect(refreshedPurchase.status).toBe(200);
    expect(Number(refreshedPurchase.body.returnCredit)).toBe(100);
  });

  it('lists purchase returns for the purchase', async () => {
    const res = await t
      .request()
      .get(`/api/purchase-returns?purchaseId=${purchase.body.id}&paged=1&limit=20`)
      .set(authHeaders(token));
    expect(res.status).toBe(200);
    expect(res.body.items.some((r) => r.id === returnId)).toBe(true);
  });

  it('rejects return qty above remaining purchased', async () => {
    const line = (purchase.body.items || [])[0];
    const res = await t
      .request()
      .post('/api/purchase-returns')
      .set(authHeaders(token))
      .send({
        purchaseId: purchase.body.id,
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 99,
            batchId: line?.batchId,
            batchNo: line?.batchNo || 'PUR1',
            tradePrice: 50,
          },
        ],
      });
    expect(res.status).toBe(400);
    expect(String(res.body.error || '')).toMatch(/exceeds purchased/i);
  });
});
