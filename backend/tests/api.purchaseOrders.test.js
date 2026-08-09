import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import {
  createTestApp,
  setupShop,
  authHeaders,
  createProduct,
  createSupplier,
} from './helpers.js';

describe('API purchase orders', () => {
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
      name: 'PO Item',
      sku: 'POITEM1',
      sellingPrice: 100,
      costPrice: 50,
      stock: 5,
    });
    expect(p.status).toBe(201);
    product = p.body;

    const s = await createSupplier(t.request(), token, { name: 'PO Supplier Co' });
    expect(s.status).toBe(201);
    supplier = s.body;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('creates a PO without changing stock', async () => {
    const before = await t.request().get(`/api/products/${product.id}`).set(authHeaders(token));
    const stockBefore = Number(before.body.stock);

    const res = await t
      .request()
      .post('/api/purchase-orders')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        items: [
          {
            productId: product.id,
            quantity: 10,
            tradePrice: 50,
          },
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.poNumber).toMatch(/^PO-/);
    expect(res.body.status).toBe('open');
    expect(res.body.items[0].quantity).toBe(10);
    expect(res.body.items[0].receivedQty).toBe(0);
    expect(res.body.items[0].remainingQty).toBe(10);

    const after = await t.request().get(`/api/products/${product.id}`).set(authHeaders(token));
    expect(Number(after.body.stock)).toBe(stockBefore);
  });

  it('partial receive updates PO then closes on full receive', async () => {
    const create = await t
      .request()
      .post('/api/purchase-orders')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        items: [{ productId: product.id, quantity: 10, tradePrice: 40 }],
      });
    expect(create.status).toBe(201);
    const poId = create.body.id;

    const partial = await t
      .request()
      .post('/api/purchases')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        supplierName: supplier.name,
        purchaseOrderId: poId,
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 4,
            receivedQty: 4,
            tradePrice: 40,
            total: 160,
          },
        ],
        discount: 0,
        paidAmount: 160,
        payMethod: 'cash',
      });
    expect(partial.status).toBe(201);
    expect(partial.body.purchaseOrderId).toBe(poId);

    const mid = await t.request().get(`/api/purchase-orders/${poId}`).set(authHeaders(token));
    expect(mid.status).toBe(200);
    expect(mid.body.status).toBe('partial');
    expect(mid.body.items[0].receivedQty).toBe(4);
    expect(mid.body.items[0].remainingQty).toBe(6);

    const rest = await t
      .request()
      .post('/api/purchases')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        supplierName: supplier.name,
        purchaseOrderId: poId,
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 6,
            receivedQty: 6,
            tradePrice: 40,
            total: 240,
          },
        ],
        discount: 0,
        paidAmount: 240,
        payMethod: 'cash',
      });
    expect(rest.status).toBe(201);

    const done = await t.request().get(`/api/purchase-orders/${poId}`).set(authHeaders(token));
    expect(done.body.status).toBe('closed');
    expect(done.body.items[0].remainingQty).toBe(0);
    expect(done.body.receipts?.length).toBe(2);
  });

  it('rejects over-receive against PO', async () => {
    const create = await t
      .request()
      .post('/api/purchase-orders')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        items: [{ productId: product.id, quantity: 2, tradePrice: 40 }],
      });
    expect(create.status).toBe(201);

    const bad = await t
      .request()
      .post('/api/purchases')
      .set(authHeaders(token))
      .send({
        supplierId: supplier.id,
        supplierName: supplier.name,
        purchaseOrderId: create.body.id,
        items: [
          {
            productId: product.id,
            productName: product.name,
            quantity: 5,
            receivedQty: 5,
            tradePrice: 40,
            total: 200,
          },
        ],
        discount: 0,
        paidAmount: 200,
      });
    expect(bad.status).toBe(400);
  });
});
