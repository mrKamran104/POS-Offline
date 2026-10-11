import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  createTestApp,
  setupShop,
  authHeaders,
  createProduct,
  createSupplier,
  createPurchase,
} from './helpers.js';

describe('API purchases & suppliers', () => {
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
      name: 'Purchase Item',
      sku: 'PURITEM1',
      sellingPrice: 80,
      costPrice: 40,
      stock: 10,
    });
    expect(p.status).toBe(201);
    product = p.body;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('creates a supplier', async () => {
    const res = await createSupplier(t.request(), token, {
      name: 'MediSupply Co',
      phone: '03009998877',
    });
    expect(res.status).toBe(201);
    expect(res.body.id).toBeTruthy();
    expect(res.body.name).toBe('MediSupply Co');
    supplier = res.body;

    const list = await t.request().get('/api/suppliers').set(authHeaders(token));
    expect(list.status).toBe(200);
    expect(list.body.some((s) => s.id === supplier.id)).toBe(true);
  });

  it('rejects purchase with no items', async () => {
    const res = await t
      .request()
      .post('/api/purchases')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        supplierName: supplier.name,
        items: [],
        paidAmount: 0,
      });
    expect(res.status).toBe(400);
  });

  it('creates a paid purchase and increases stock', async () => {
    const purchase = await createPurchase(t.request(), token, {
      supplier,
      product,
      quantity: 5,
      tradePrice: 40,
    });
    expect(purchase.status).toBe(201);
    expect(purchase.body.id || purchase.body.purchaseNumber).toBeTruthy();
    expect(Number(purchase.body.total)).toBe(200);

    const refreshed = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    expect(refreshed.status).toBe(200);
    expect(Number(refreshed.body.stock)).toBe(15);
  });

  it('lists purchases including the new one', async () => {
    const res = await t.request().get('/api/purchases').set(authHeaders(token));
    expect(res.status).toBe(200);
    const items = Array.isArray(res.body) ? res.body : res.body.items || [];
    expect(items.length).toBeGreaterThanOrEqual(1);
    expect(items.some((p) => Number(p.total) === 200)).toBe(true);
  });

  it('stores exclusive GST on purchase total', async () => {
    const lineTotal = 400;
    const tax = 4;
    const res = await t
      .request()
      .post('/api/purchases')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        supplierName: supplier.name,
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 10,
            receivedQty: 10,
            tradePrice: 40,
            total: lineTotal,
            taxRatePercent: 1,
            batchNo: 'TAX1',
            expiryDate: '2031-06-30',
          },
        ],
        discount: 0,
        paidAmount: lineTotal + tax,
        payMethod: 'cash',
      });
    expect(res.status).toBe(201);
    expect(Number(res.body.tax)).toBe(4);
    expect(Number(res.body.total)).toBe(404);
    const line = (res.body.items || [])[0];
    expect(Number(line?.tax)).toBe(4);
    expect(Number(line?.taxRatePercent)).toBe(1);
  });

  it('extracts GST when line TP is tax-inclusive', async () => {
    const res = await t
      .request()
      .post('/api/purchases')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        supplierName: supplier.name,
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 10,
            receivedQty: 10,
            tradePrice: 40,
            total: 400,
            taxRatePercent: 18,
            taxInclusive: true,
            batchNo: 'INC1',
            expiryDate: '2031-06-30',
          },
        ],
        discount: 0,
        paidAmount: 400,
        payMethod: 'cash',
      });
    expect(res.status).toBe(201);
    expect(Number(res.body.tax)).toBe(61.02);
    expect(Number(res.body.total)).toBe(400);
    const line = (res.body.items || [])[0];
    expect(Number(line?.tax)).toBe(61.02);
    expect(Number(line?.total)).toBe(338.98);
    expect(line?.taxInclusive).toBe(true);
  });

  it('sums different per-line GST rates', async () => {
    const p2 = await createProduct(t.request(), token, {
      name: 'Herbal Item',
      sku: 'HERB1',
      sellingPrice: 100,
      costPrice: 50,
      stock: 0,
    });
    expect(p2.status).toBe(201);
    const res = await t
      .request()
      .post('/api/purchases')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        supplierName: supplier.name,
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 10,
            receivedQty: 10,
            tradePrice: 40,
            total: 400,
            taxRatePercent: 1,
            batchNo: 'MIX1',
            expiryDate: '2031-06-30',
          },
          {
            productId: p2.body.id,
            productName: p2.body.name,
            quantity: 2,
            receivedQty: 2,
            tradePrice: 50,
            total: 100,
            taxRatePercent: 18,
            batchNo: 'MIX2',
            expiryDate: '2031-06-30',
          },
        ],
        discount: 0,
        paidAmount: 522,
        payMethod: 'cash',
      });
    expect(res.status).toBe(201);
    // 400*1% = 4; 100*18% = 18 → tax 22, total 522
    expect(Number(res.body.tax)).toBe(22);
    expect(Number(res.body.total)).toBe(522);
  });

  it('lists purchases with SQL paging, q, and pay-status filters', async () => {
    const unpaid = await t
      .request()
      .post('/api/purchases')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        supplierName: supplier.name,
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 3,
            receivedQty: 3,
            tradePrice: 40,
            total: 120,
            batchNo: 'UNP1',
            expiryDate: '2031-06-30',
          },
        ],
        discount: 0,
        paidAmount: 0,
        payMethod: 'cash',
      });
    expect(unpaid.status).toBe(201);
    expect(unpaid.body.status).toBe('unpaid');

    const partial = await t
      .request()
      .post('/api/purchases')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        supplierName: supplier.name,
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 4,
            receivedQty: 4,
            tradePrice: 40,
            total: 160,
            batchNo: 'PAR1',
            expiryDate: '2031-06-30',
          },
        ],
        discount: 0,
        paidAmount: 50,
        payMethod: 'cash',
      });
    expect(partial.status).toBe(201);
    expect(partial.body.status).toBe('partial');

    const byStatus = await t
      .request()
      .get('/api/purchases?status=unpaid&paged=1&limit=50')
      .set(authHeaders(token));
    expect(byStatus.status).toBe(200);
    expect(Array.isArray(byStatus.body.items)).toBe(true);
    expect(byStatus.body.total).toBeGreaterThanOrEqual(1);
    expect(byStatus.body.items.every((p) => p.status === 'unpaid')).toBe(true);
    expect(byStatus.body.items.some((p) => p.id === unpaid.body.id)).toBe(true);

    const byPartial = await t
      .request()
      .get('/api/purchases?status=partial&paged=1&limit=50')
      .set(authHeaders(token));
    expect(byPartial.status).toBe(200);
    expect(byPartial.body.items.every((p) => p.status === 'partial')).toBe(true);
    expect(byPartial.body.items.some((p) => p.id === partial.body.id)).toBe(true);

    const byQ = await t
      .request()
      .get(`/api/purchases?q=${encodeURIComponent(supplier.name)}&paged=1&limit=20`)
      .set(authHeaders(token));
    expect(byQ.status).toBe(200);
    expect(byQ.body.items.length).toBeGreaterThanOrEqual(1);
    expect(byQ.body.items.every((p) => String(p.supplierName || '').includes(supplier.name))).toBe(
      true
    );

    const page = await t
      .request()
      .get('/api/purchases?paged=1&limit=1&offset=0')
      .set(authHeaders(token));
    expect(page.status).toBe(200);
    expect(page.body.items).toHaveLength(1);
    expect(page.body.total).toBeGreaterThanOrEqual(2);
    expect(page.body.limit).toBe(1);
  });
});
