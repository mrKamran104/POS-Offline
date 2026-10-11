/**
 * Shared helpers for backend API integration tests.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../createApp.js';

export async function createTestApp() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'payilo-api-test-'));
  // Web/dev path — license middleware must not block.
  const prevDesktop = process.env.IS_DESKTOP;
  process.env.IS_DESKTOP = '0';

  const handle = await createApp({
    dataDir,
    serveStatic: false,
    APP_VERSION: 'test',
  });

  return {
    ...handle,
    request: () => request(handle.app),
    async cleanup() {
      await handle.close();
      if (prevDesktop === undefined) delete process.env.IS_DESKTOP;
      else process.env.IS_DESKTOP = prevDesktop;
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

export async function setupShop(agent, overrides = {}) {
  const body = {
    email: 'admin@test.local',
    password: 'testpass123',
    fullName: 'Test Admin',
    companyName: 'Test Shop',
    phone: '03001234567',
    ...overrides,
  };
  const res = await agent.post('/api/auth/setup').send(body);
  return { res, body };
}

export function authHeaders(token) {
  return { 'X-Session-Token': token };
}

let uniqSeq = 0;
function uniq(prefix) {
  uniqSeq += 1;
  return `${prefix}${Date.now().toString(36).toUpperCase()}${uniqSeq}`;
}

/** Create a catalog product; optional stock via Stock Adjust (Opening). */
export async function createProduct(agent, token, overrides = {}) {
  const {
    stock = 10,
    looseQty = 0,
    batchNo = 'B1',
    expiryDate = '2030-12-31',
    ...rest
  } = overrides;
  const payload = {
    name: 'Test Product',
    sku: uniq('SKU'),
    unit: 'Pcs',
    sellingPrice: 100,
    costPrice: 50,
    category: 'Test',
    ...rest,
  };
  delete payload.stock;
  delete payload.looseQty;
  delete payload.batchNo;
  delete payload.expiryDate;

  const created = await agent.post('/api/products').set(authHeaders(token)).send(payload);
  if (created.status !== 201) return created;

  const wantStock = Math.max(0, Math.floor(Number(stock) || 0));
  const wantLoose = Math.max(0, Number(looseQty) || 0);
  if (wantStock <= 0 && wantLoose <= 0) return created;

  const pack = Number(created.body.unitsPerPack) || 0;
  const adjPayload =
    pack > 1
      ? {
          productId: created.body.id,
          quantityDelta: 0,
          looseQtyDelta: wantStock * pack + wantLoose,
          reason: 'opening',
          notes: 'Test opening stock',
          batchNo,
          expiryDate,
        }
      : {
          productId: created.body.id,
          quantityDelta: wantStock,
          reason: 'opening',
          notes: 'Test opening stock',
          batchNo,
          expiryDate,
        };

  const adj = await agent
    .post('/api/stock-adjustments')
    .set(authHeaders(token))
    .send(adjPayload);
  if (adj.status !== 201) return adj;

  return {
    status: 201,
    body: {
      ...created.body,
      ...(adj.body.product || {}),
    },
  };
}

export function createCustomer(agent, token, overrides = {}) {
  const payload = {
    name: 'Test Customer',
    phone: uniq('03').slice(0, 11),
    ...overrides,
  };
  return agent.post('/api/customers').set(authHeaders(token)).send(payload);
}

export function createSupplier(agent, token, overrides = {}) {
  const payload = {
    name: uniq('Supplier '),
    phone: uniq('03').slice(0, 11),
    ...overrides,
  };
  return agent.post('/api/suppliers').set(authHeaders(token)).send(payload);
}

/** Purchase that receives stock. Defaults to fully paid; pass paidAmount for credit/partial. */
export function createPurchase(
  agent,
  token,
  { supplier, product, quantity = 5, tradePrice, paidAmount } = {}
) {
  const qty = Number(quantity) || 1;
  const tp = tradePrice != null ? Number(tradePrice) : Number(product.costPrice) || 50;
  const lineTotal = Math.round(qty * tp * 100) / 100;
  const paid = paidAmount != null ? Number(paidAmount) : lineTotal;
  return agent
    .post('/api/purchases')
    .set(authHeaders(token))
    .send({
      supplierId: supplier?.id,
      supplierName: supplier?.name || 'Walk-in Supplier',
      items: [
        {
          productId: product.id,
          productName: product.name,
          quantity: qty,
          receivedQty: qty,
          tradePrice: tp,
          total: lineTotal,
          batchNo: 'PUR1',
          expiryDate: '2031-06-30',
        },
      ],
      discount: 0,
      paidAmount: paid,
      payMethod: 'cash',
    });
}

function saleLinePayload(product, quantity) {
  const qty = Number(quantity) || 1;
  const price = Number(product.sellingPrice) || 0;
  const subtotal = Math.round(qty * price * 100) / 100;
  return {
    items: [
      {
        productId: product.id,
        productName: product.name,
        quantity: qty,
        sellingPrice: price,
        costPrice: Number(product.costPrice) || 0,
        total: subtotal,
      },
    ],
    subtotal,
    discount: 0,
    tax: 0,
    total: subtotal,
  };
}

/** Cash sale for a single product line at catalog selling price. */
export async function createCashSale(agent, token, product, { quantity = 1 } = {}) {
  const base = saleLinePayload(product, quantity);
  return agent
    .post('/api/invoices')
    .set(authHeaders(token))
    .send({
      customerName: 'Walk-in Customer',
      ...base,
      paymentMethod: 'cash',
      cashAmount: base.total,
    });
}

/** Full credit sale for a registered customer. */
export async function createCreditSale(agent, token, product, customer, { quantity = 1 } = {}) {
  const base = saleLinePayload(product, quantity);
  return agent
    .post('/api/invoices')
    .set(authHeaders(token))
    .send({
      customerId: customer.id,
      customerName: customer.name,
      ...base,
      paymentMethod: 'credit',
      creditAmount: base.total,
    });
}
