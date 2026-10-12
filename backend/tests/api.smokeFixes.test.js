/**
 * End-to-end smoke for priority bugfixes (payment split, tax, import, backup, credit).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  createTestApp,
  setupShop,
  authHeaders,
  createProduct,
  createCustomer,
  createCashSale,
  createCreditSale,
} from './helpers.js';

describe('API smoke — priority fixes', () => {
  let t;
  let token;
  let product;
  let settingsId;

  beforeAll(async () => {
    t = await createTestApp();
    const { res } = await setupShop(t.request());
    expect(res.status).toBe(201);
    token = res.body.token;

    const settings = await t.request().get('/api/settings/invoice').set(authHeaders(token));
    expect(settings.status).toBe(200);
    settingsId = settings.body.id;

    const created = await createProduct(t.request(), token, {
      name: 'Smoke Item',
      sku: 'SMOKE1',
      sellingPrice: 100,
      costPrice: 40,
      stock: 50,
    });
    expect(created.status).toBe(201);
    product = created.body;
  }, 60_000);

  afterAll(async () => {
    await t?.cleanup();
  });

  it('rejects fractional sale quantity', async () => {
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
            quantity: 1.5,
            sellingPrice: 100,
            costPrice: 40,
            total: 150,
          },
        ],
        subtotal: 150,
        discount: 0,
        tax: 0,
        total: 150,
        paymentMethod: 'cash',
        cashAmount: 150,
      });
    expect(res.status).toBe(400);
    expect(String(res.body.error || '')).toMatch(/whole numbers/i);
  });

  it('rejects cash invoice that sneaks credit amount (create)', async () => {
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
        paymentMethod: 'cash',
        cashAmount: 100,
        creditAmount: 100,
      });
    expect(res.status).toBe(400);
    expect(String(res.body.error || '')).toMatch(/Mixed payment|other tender/i);
  });

  it('rejects invoice edit with underpaid mixed split', async () => {
    const sale = await createCashSale(t.request(), token, product, { quantity: 1 });
    expect(sale.status).toBe(201);

    const edit = await t
      .request()
      .put(`/api/invoices/${sale.body.id}`)
      .set(authHeaders(token))
      .send({
        customerName: sale.body.customerName || 'Walk-in Customer',
        items: sale.body.items,
        subtotal: sale.body.subtotal,
        discount: sale.body.discount || 0,
        tax: sale.body.tax || 0,
        total: sale.body.total,
        paymentMethod: 'mixed',
        cashAmount: 1,
        cardAmount: 0,
        creditAmount: 0,
      });
    expect(edit.status).toBe(400);
    expect(String(edit.body.error || '')).toMatch(/must equal bill total|Payment split/i);
  });

  it('ignores client taxRatePercent=0 when shop tax is enabled', async () => {
    const get = await t.request().get('/api/settings/invoice').set(authHeaders(token));
    const tpl = { ...(get.body.templateConfig || {}), taxEnabled: true, taxRatePercent: 10 };
    const put = await t
      .request()
      .put(`/api/settings/invoice/${settingsId}`)
      .set(authHeaders(token))
      .send({ templateConfig: tpl });
    expect(put.status).toBe(200);

    // Client claims 0% tax / tax=0 — server must reject mismatch vs 10%.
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
            taxRatePercent: 0,
          },
        ],
        subtotal: 100,
        discount: 0,
        tax: 0,
        total: 100,
        paymentMethod: 'cash',
        cashAmount: 100,
      });
    expect(res.status).toBe(400);
    expect(String(res.body.error || '')).toMatch(/[Tt]ax/);

    // Correct tax passes.
    const ok = await t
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
            taxRatePercent: 0, // ignored — shop 10% wins
          },
        ],
        subtotal: 100,
        discount: 0,
        tax: 10,
        total: 110,
        paymentMethod: 'cash',
        cashAmount: 110,
      });
    expect(ok.status).toBe(201);
    expect(Number(ok.body.tax)).toBe(10);
    expect(Number(ok.body.total)).toBe(110);

    // Disable tax again for later tests.
    await t
      .request()
      .put(`/api/settings/invoice/${settingsId}`)
      .set(authHeaders(token))
      .send({
        templateConfig: { ...(tpl || {}), taxEnabled: false, taxRatePercent: 0 },
      });
  });

  it('enforces credit limit on credit sale', async () => {
    // Ensure tax off so credit helper (tax:0) is valid for this shop.
    const get = await t.request().get('/api/settings/invoice').set(authHeaders(token));
    await t
      .request()
      .put(`/api/settings/invoice/${settingsId}`)
      .set(authHeaders(token))
      .send({
        templateConfig: {
          ...(get.body.templateConfig || {}),
          taxEnabled: false,
          taxRatePercent: 0,
        },
      });

    const cust = await createCustomer(t.request(), token, {
      name: 'Limited Buyer',
      phone: '03001112233',
      creditLimit: 150,
    });
    expect(cust.status).toBe(201);

    const first = await createCreditSale(t.request(), token, product, cust.body, { quantity: 1 });
    expect(first.status).toBe(201);

    const over = await createCreditSale(t.request(), token, product, cust.body, { quantity: 1 });
    // 100 + 100 = 200 > 150
    expect(over.status).toBe(400);
    expect(String(over.body.error || '')).toMatch(/[Cc]redit limit/i);
  });

  it('applies rowNumOffset so chunked import errors keep absolute CSV row numbers', async () => {
    const csv = [
      'Name,SKU,Barcode,Pieces per Pack,Unit,Retail / MRP,Category',
      ',BAD-EMPTY,,10,Strip,10,Human',
    ].join('\n');
    const res = await t
      .request()
      .post('/api/products/import')
      .set(authHeaders(token))
      .send({ csv, mode: 'create', chunked: true, rowNumOffset: 5000 });
    expect(res.status).toBe(200);
    expect(res.body.errors?.[0]?.rowNum).toBe(5002);
  });

  it('accepts product-import JSON bodies larger than the default 2mb API limit', async () => {
    // Human DRAP masters are ~20MB; default express.json is 2mb — import uses 40mb.
    const csv = [
      'Name,SKU,Barcode,Pieces per Pack,Unit,Retail / MRP,Category',
      'Large Body Item,LG-BODY-1,,10,Strip,10,Human',
    ].join('\n');

    const res = await t
      .request()
      .post('/api/products/import')
      .set(authHeaders(token))
      .send({
        csv,
        mode: 'create',
        // Ignored by the route; only inflates the JSON body past 2mb.
        _pad: 'x'.repeat(2.5 * 1024 * 1024),
      });

    expect(res.status).not.toBe(413);
    expect(String(res.body?.error || '')).not.toMatch(/too large/i);
    expect(res.status).toBe(200);
    expect(res.body.created).toBeGreaterThanOrEqual(1);
  });

  it('imports CSV packs sharing Barcode Alt without failing later packs', async () => {
    const csv = [
      'Name,SKU,Barcode,Barcode Alt,Pieces per Pack,Unit,Retail / MRP,Category',
      'Med Pack A,IMP-A1,1111111111111,REG99,10,Strip,25,Human',
      'Med Pack B,IMP-B1,2222222222222,REG99,20,Strip,40,Human',
      'Junk Code,IMP-C1,000,REG98,10,Strip,15,Human',
    ].join('\n');

    const res = await t
      .request()
      .post('/api/products/import')
      .set(authHeaders(token))
      .send({ csv, mode: 'upsert' });
    expect(res.status).toBe(200);
    expect(res.body.created).toBeGreaterThanOrEqual(2);
    expect((res.body.errors || []).length).toBe(0);

    const list = await t
      .request()
      .get('/api/products?q=IMP-')
      .set(authHeaders(token));
    expect(list.status).toBe(200);
    const items = Array.isArray(list.body) ? list.body : list.body.items || [];
    const a = items.find((p) => p.sku === 'IMP-A1');
    const b = items.find((p) => p.sku === 'IMP-B1');
    const c = items.find((p) => p.sku === 'IMP-C1');
    expect(a).toBeTruthy();
    expect(b).toBeTruthy();
    expect(c).toBeTruthy();
    // First pack may keep REG99; second pack soft-skips colliding alt.
    expect(a.barcodeAlt === 'REG99' || b.barcodeAlt === 'REG99').toBe(true);
    const bothAlts = Boolean(a.barcodeAlt) && Boolean(b.barcodeAlt);
    expect(bothAlts && a.barcodeAlt === b.barcodeAlt).toBe(false);
    expect(c.barcode).toBeFalsy();
  });

  it('lists products with paged response', async () => {
    const res = await t
      .request()
      .get('/api/products?limit=5&offset=0')
      .set(authHeaders(token));
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.items)).toBe(true);
    expect(typeof res.body.total).toBe('number');
    expect(res.body.limit).toBe(5);
  });

  it('backup-sqlite rejects path outside dataDir/backups', async () => {
    const evil = path.join(os.tmpdir(), `payilo-evil-${Date.now()}.db`);
    const res = await t.request().post('/api/system/backup-sqlite').send({ destPath: evil });
    expect(res.status).toBe(400);
    expect(String(res.body.error || '')).toMatch(/must be under|Backup path/i);
  });

  it('backup-sqlite writes under dataDir/backups on loopback', async () => {
    const dest = path.join(t.dataDir, 'backups', `smoke-${Date.now()}.db`);
    const res = await t.request().post('/api/system/backup-sqlite').send({ destPath: dest });
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(fs.existsSync(dest)).toBe(true);
    const st = fs.statSync(dest);
    expect(st.size).toBeGreaterThan(0);
  });

  it('app/info exposes dataDir on loopback', async () => {
    const res = await t.request().get('/api/app/info');
    expect(res.status).toBe(200);
    expect(res.body.dbProvider).toBe('sqlite');
    // supertest hits loopback — paths should be present
    expect(res.body.dataDir).toBeTruthy();
  });

  it('cash sale still deducts stock (regression)', async () => {
    const before = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    const stockBefore = Number(before.body.stock);
    const sale = await createCashSale(t.request(), token, product, { quantity: 2 });
    expect(sale.status).toBe(201);
    const after = await t
      .request()
      .get(`/api/products/${product.id}`)
      .set(authHeaders(token));
    expect(Number(after.body.stock)).toBe(stockBefore - 2);
  });
});
