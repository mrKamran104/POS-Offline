import { v4 as uuidv4 } from 'uuid';

/** SKU / phone markers so demo rows can be cleared safely. */
export const DEMO_SKU_PREFIX = 'DEMO-';
export const DEMO_CUSTOMER_PHONE_PREFIX = '0300DEMO';
export const DEMO_SUPPLIER_PHONE = '0300DEMOSUP';
const DEMO_NAME_MARKER = '(Demo)';
const DEMO_DESC_MARKER = '__payilo_demo__';

const DEMO_PRODUCTS = [
  { sku: 'DEMO-TEA', name: 'Tapal Danedar Tea 900g (Demo)', category: 'Grocery', cost: 850, sell: 1050, stock: 24, barcode: '8901030899991' },
  { sku: 'DEMO-SUGAR', name: 'Sugar 1kg (Demo)', category: 'Grocery', cost: 140, sell: 170, stock: 50, barcode: '8901030899992' },
  { sku: 'DEMO-RICE', name: 'Basmati Rice 5kg (Demo)', category: 'Grocery', cost: 1100, sell: 1350, stock: 18, barcode: '8901030899993' },
  { sku: 'DEMO-OIL', name: 'Cooking Oil 1L (Demo)', category: 'Grocery', cost: 480, sell: 560, stock: 30, barcode: '8901030899994' },
  { sku: 'DEMO-FLOUR', name: 'Atta 10kg (Demo)', category: 'Grocery', cost: 950, sell: 1150, stock: 12, barcode: '8901030899995' },
  { sku: 'DEMO-MILK', name: 'Milk Pack 1L (Demo)', category: 'Dairy', cost: 180, sell: 220, stock: 40, barcode: '8901030899996' },
  { sku: 'DEMO-YOG', name: 'Yogurt 400g (Demo)', category: 'Dairy', cost: 90, sell: 120, stock: 25, barcode: '8901030899997' },
  { sku: 'DEMO-BREAD', name: 'Bread Large (Demo)', category: 'Bakery', cost: 100, sell: 140, stock: 20, barcode: '8901030899998' },
  { sku: 'DEMO-EGGS', name: 'Eggs Dozen (Demo)', category: 'Dairy', cost: 280, sell: 360, stock: 35, barcode: '8901030899999' },
  { sku: 'DEMO-SOAP', name: 'Soap Bar (Demo)', category: 'Personal Care', cost: 60, sell: 90, stock: 48, barcode: '8901030900001' },
  { sku: 'DEMO-SHAM', name: 'Shampoo 180ml (Demo)', category: 'Personal Care', cost: 320, sell: 420, stock: 16, barcode: '8901030900002' },
  { sku: 'DEMO-TOOTH', name: 'Toothpaste 100g (Demo)', category: 'Personal Care', cost: 150, sell: 210, stock: 28, barcode: '8901030900003' },
  { sku: 'DEMO-CHIPS', name: 'Chips Pack (Demo)', category: 'Snacks', cost: 40, sell: 60, stock: 60, barcode: '8901030900004' },
  { sku: 'DEMO-BISCUIT', name: 'Biscuit Pack (Demo)', category: 'Snacks', cost: 50, sell: 80, stock: 45, barcode: '8901030900005' },
  { sku: 'DEMO-JUICE', name: 'Juice 1L (Demo)', category: 'Beverages', cost: 200, sell: 280, stock: 22, barcode: '8901030900006' },
  { sku: 'DEMO-WATER', name: 'Water Bottle 1.5L (Demo)', category: 'Beverages', cost: 50, sell: 80, stock: 80, barcode: '8901030900007' },
  { sku: 'DEMO-COLA', name: 'Soft Drink 1.5L (Demo)', category: 'Beverages', cost: 140, sell: 190, stock: 36, barcode: '8901030900008' },
  { sku: 'DEMO-DETER', name: 'Detergent 1kg (Demo)', category: 'Household', cost: 280, sell: 360, stock: 20, barcode: '8901030900009' },
  { sku: 'DEMO-TISSUE', name: 'Tissue Box (Demo)', category: 'Household', cost: 120, sell: 180, stock: 15, barcode: '8901030900010' },
  { sku: 'DEMO-BATTERY', name: 'AA Batteries 4pc (Demo)', category: 'Electronics', cost: 200, sell: 280, stock: 14, barcode: '8901030900011' },
];

const DEMO_CUSTOMERS = [
  { name: 'Walk-in Customer (Demo)', phone: `${DEMO_CUSTOMER_PHONE_PREFIX}01`, email: '', address: '' },
  { name: 'Ahmed Khan (Demo)', phone: `${DEMO_CUSTOMER_PHONE_PREFIX}02`, email: 'ahmed.demo@example.com', address: 'Demo Street' },
];

const DEMO_SUPPLIERS = [
  { name: 'Demo Wholesale Supplier', phone: DEMO_SUPPLIER_PHONE, email: 'supplier.demo@example.com', address: 'Demo Market' },
];

function parseItemsJson(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    if (Array.isArray(parsed)) return parsed;
    if (parsed && Array.isArray(parsed.lines)) return parsed.lines;
    return [];
  } catch {
    return [];
  }
}

function itemsTouchDemo(items, demoProductIds) {
  for (const it of items) {
    if (it?.productId && demoProductIds.has(String(it.productId))) return true;
    if (String(it?.sku || '').startsWith(DEMO_SKU_PREFIX)) return true;
    const name = String(it?.productName || it?.name || '');
    if (name.includes(DEMO_NAME_MARKER)) return true;
  }
  return false;
}

function nameLooksDemo(name) {
  return String(name || '').includes(DEMO_NAME_MARKER);
}

function supplierNameLooksDemo(name) {
  const n = String(name || '');
  return n.includes('Demo Wholesale') || n.includes(DEMO_NAME_MARKER);
}

function tableExists(db, name) {
  return !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type='table' AND name=?`).get(name);
}

function loadDemoProductIds(db) {
  const rows = db
    .prepare(
      `SELECT id FROM products
       WHERE sku LIKE ?
          OR IFNULL(description,'') = ?
          OR name LIKE ?`
    )
    .all(`${DEMO_SKU_PREFIX}%`, DEMO_DESC_MARKER, `%${DEMO_NAME_MARKER}%`);
  return new Set(rows.map((r) => String(r.id)));
}

function loadDemoCustomerIds(db) {
  const rows = db
    .prepare(
      `SELECT id FROM customers
       WHERE phone LIKE ? OR name LIKE ?`
    )
    .all(`${DEMO_CUSTOMER_PHONE_PREFIX}%`, `%${DEMO_NAME_MARKER}%`);
  return new Set(rows.map((r) => String(r.id)));
}

function loadDemoSupplierIds(db) {
  const rows = db
    .prepare(
      `SELECT id FROM suppliers
       WHERE phone = ? OR IFNULL(notes,'') = ? OR name LIKE ?`
    )
    .all(DEMO_SUPPLIER_PHONE, DEMO_DESC_MARKER, '%Demo Wholesale%');
  return new Set(rows.map((r) => String(r.id)));
}

function partyTouchesDemo(row, demoCustomerIds) {
  if (row.customer_id && demoCustomerIds.has(String(row.customer_id))) return true;
  return nameLooksDemo(row.customer_name);
}

function collectDemoInvoiceIds(db, demoProductIds, demoCustomerIds) {
  if (!tableExists(db, 'invoices')) return [];
  const ids = [];
  for (const row of db.prepare('SELECT id, customer_id, customer_name, items FROM invoices').all()) {
    if (partyTouchesDemo(row, demoCustomerIds) || itemsTouchDemo(parseItemsJson(row.items), demoProductIds)) {
      ids.push(row.id);
    }
  }
  return ids;
}

function collectDemoPurchaseIds(db, demoProductIds, demoSupplierIds) {
  if (!tableExists(db, 'purchases')) return [];
  const ids = [];
  for (const row of db.prepare('SELECT id, supplier_id, supplier_name, items FROM purchases').all()) {
    if (row.supplier_id && demoSupplierIds.has(String(row.supplier_id))) {
      ids.push(row.id);
      continue;
    }
    if (supplierNameLooksDemo(row.supplier_name)) {
      ids.push(row.id);
      continue;
    }
    if (itemsTouchDemo(parseItemsJson(row.items), demoProductIds)) ids.push(row.id);
  }
  return ids;
}

function collectDemoQuotationIds(db, demoProductIds, demoCustomerIds) {
  if (!tableExists(db, 'quotations')) return [];
  const ids = [];
  for (const row of db.prepare('SELECT id, customer_id, customer_name, items FROM quotations').all()) {
    if (partyTouchesDemo(row, demoCustomerIds) || itemsTouchDemo(parseItemsJson(row.items), demoProductIds)) {
      ids.push(row.id);
    }
  }
  return ids;
}

function collectDemoReturnIds(db, demoProductIds, demoCustomerIds, demoInvoiceIds) {
  if (!tableExists(db, 'returns')) return [];
  const invoiceSet = new Set(demoInvoiceIds);
  const ids = [];
  for (const row of db
    .prepare('SELECT id, invoice_id, customer_id, customer_name, items FROM returns')
    .all()) {
    if (row.invoice_id && invoiceSet.has(row.invoice_id)) {
      ids.push(row.id);
      continue;
    }
    if (partyTouchesDemo(row, demoCustomerIds) || itemsTouchDemo(parseItemsJson(row.items), demoProductIds)) {
      ids.push(row.id);
    }
  }
  return ids;
}

function collectDemoPurchaseReturnIds(db, demoProductIds, demoSupplierIds) {
  if (!tableExists(db, 'purchase_returns')) return [];
  const ids = [];
  for (const row of db
    .prepare('SELECT id, supplier_id, supplier_name, items FROM purchase_returns')
    .all()) {
    if (row.supplier_id && demoSupplierIds.has(String(row.supplier_id))) {
      ids.push(row.id);
      continue;
    }
    if (supplierNameLooksDemo(row.supplier_name) || String(row.supplier_name || '').includes('Demo')) {
      ids.push(row.id);
      continue;
    }
    if (itemsTouchDemo(parseItemsJson(row.items), demoProductIds)) ids.push(row.id);
  }
  return ids;
}

function collectDemoHeldIds(db, demoProductIds, demoCustomerIds) {
  if (!tableExists(db, 'held_bills')) return [];
  const ids = [];
  for (const row of db
    .prepare('SELECT id, customer_id, customer_name, items FROM held_bills')
    .all()) {
    if (partyTouchesDemo(row, demoCustomerIds) || itemsTouchDemo(parseItemsJson(row.items), demoProductIds)) {
      ids.push(row.id);
    }
  }
  return ids;
}

function countDemoCreditPayments(db, demoCustomerIds) {
  if (!tableExists(db, 'credit_payments')) return 0;
  let n = 0;
  for (const row of db.prepare('SELECT customer_id, customer_name FROM credit_payments').all()) {
    if (row.customer_id && demoCustomerIds.has(String(row.customer_id))) {
      n += 1;
      continue;
    }
    if (nameLooksDemo(row.customer_name)) n += 1;
  }
  return n;
}

function countDemoSupplierPayments(db, demoSupplierIds) {
  if (!tableExists(db, 'supplier_payments')) return 0;
  let n = 0;
  for (const row of db.prepare('SELECT supplier_id, supplier_name FROM supplier_payments').all()) {
    if (row.supplier_id && demoSupplierIds.has(String(row.supplier_id))) {
      n += 1;
      continue;
    }
    if (supplierNameLooksDemo(row.supplier_name)) n += 1;
  }
  return n;
}

function countDemoAdjustments(db, demoProductIds) {
  if (!tableExists(db, 'stock_adjustments')) return 0;
  if (demoProductIds.size) {
    const placeholders = [...demoProductIds].map(() => '?').join(',');
    return db
      .prepare(
        `SELECT COUNT(*) AS c FROM stock_adjustments
         WHERE product_name LIKE ? OR product_id IN (${placeholders})`
      )
      .get(`%${DEMO_NAME_MARKER}%`, ...demoProductIds).c;
  }
  return db
    .prepare(`SELECT COUNT(*) AS c FROM stock_adjustments WHERE product_name LIKE ?`)
    .get(`%${DEMO_NAME_MARKER}%`).c;
}

export function getDemoStatus(db) {
  const demoProductIds = loadDemoProductIds(db);
  const demoCustomerIds = loadDemoCustomerIds(db);
  const demoSupplierIds = loadDemoSupplierIds(db);

  const productCount = demoProductIds.size;
  const customerCount = demoCustomerIds.size;
  const supplierCount = demoSupplierIds.size;
  const invoiceCount = collectDemoInvoiceIds(db, demoProductIds, demoCustomerIds).length;
  const purchaseCount = collectDemoPurchaseIds(db, demoProductIds, demoSupplierIds).length;
  const quotationCount = collectDemoQuotationIds(db, demoProductIds, demoCustomerIds).length;
  const returnCount = collectDemoReturnIds(
    db,
    demoProductIds,
    demoCustomerIds,
    collectDemoInvoiceIds(db, demoProductIds, demoCustomerIds)
  ).length;
  const purchaseReturnCount = collectDemoPurchaseReturnIds(db, demoProductIds, demoSupplierIds).length;
  const heldCount = collectDemoHeldIds(db, demoProductIds, demoCustomerIds).length;
  const adjustmentCount = countDemoAdjustments(db, demoProductIds);
  const creditPaymentCount = countDemoCreditPayments(db, demoCustomerIds);
  const supplierPaymentCount = countDemoSupplierPayments(db, demoSupplierIds);

  return {
    loaded:
      productCount > 0 ||
      customerCount > 0 ||
      supplierCount > 0 ||
      invoiceCount > 0 ||
      purchaseCount > 0 ||
      quotationCount > 0 ||
      returnCount > 0 ||
      purchaseReturnCount > 0 ||
      heldCount > 0 ||
      adjustmentCount > 0 ||
      creditPaymentCount > 0 ||
      supplierPaymentCount > 0,
    productCount,
    customerCount,
    supplierCount,
    invoiceCount,
    purchaseCount,
    quotationCount,
    returnCount,
    purchaseReturnCount,
    heldCount,
    adjustmentCount,
    creditPaymentCount,
    supplierPaymentCount,
  };
}

export function countNonDemoCustomers(db) {
  const row = db
    .prepare(
      `SELECT COUNT(*) as c FROM customers
       WHERE phone NOT LIKE ?
         AND name NOT LIKE ?`
    )
    .get(`${DEMO_CUSTOMER_PHONE_PREFIX}%`, `%${DEMO_NAME_MARKER}%`);
  return Number(row?.c) || 0;
}

export function countNonDemoSuppliers(db) {
  const row = db
    .prepare(
      `SELECT COUNT(*) as c FROM suppliers
       WHERE phone != ?
         AND IFNULL(notes,'') != ?
         AND name NOT LIKE ?
         AND name NOT LIKE ?`
    )
    .get(DEMO_SUPPLIER_PHONE, DEMO_DESC_MARKER, '%Demo Wholesale%', `%${DEMO_NAME_MARKER}%`);
  return Number(row?.c) || 0;
}

/** Any non-demo master row — demo seed must refuse. */
export function hasLiveMasterData(db) {
  return (
    countNonDemoProducts(db) > 0 ||
    countNonDemoCustomers(db) > 0 ||
    countNonDemoSuppliers(db) > 0
  );
}

/**
 * Live create blocked while demo catalog is present (must clear all demo first).
 * Demo-marked payloads are still allowed (re-seed / internal).
 */
export function refuseLiveCreateIfDemoLoaded(db, isDemoPayload) {
  if (isDemoPayload) return null;
  const status = getDemoStatus(db);
  if (!status.loaded) return null;
  return {
    code: 'DEMO_MUST_CLEAR',
    error:
      'Demo catalog is still loaded. Clear all demo data before adding live products, customers, or suppliers.',
    ...status,
  };
}

export function seedDemoCatalog(db, _opts = {}) {
  const liveProducts = countNonDemoProducts(db);
  const liveCustomers = countNonDemoCustomers(db);
  const liveSuppliers = countNonDemoSuppliers(db);
  if (liveProducts > 0 || liveCustomers > 0 || liveSuppliers > 0) {
    return {
      refused: true,
      reason: 'Live data exists. Demo cannot be installed until the shop has no live products, customers, or suppliers.',
      nonDemoProductCount: liveProducts,
      nonDemoCustomerCount: liveCustomers,
      nonDemoSupplierCount: liveSuppliers,
      ...getDemoStatus(db),
    };
  }

  let status = getDemoStatus(db);
  if (status.productCount > 0) {
    return { alreadyLoaded: true, ...status };
  }

  // Orphan demo docs left after an old clear — wipe before re-seed
  if (status.loaded) {
    clearDemoCatalog(db);
  }

  const insertProduct = db.prepare(`
    INSERT INTO products (
      id, name, sku, barcode, barcode_alt, unit, company,
      cost_price, selling_price, wholesale_price, stock, reorder_level, max_stock,
      category, description, batch_no, expiry_date
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertCustomer = db.prepare(
    `INSERT INTO customers (id, name, email, phone, address) VALUES (?, ?, ?, ?, ?)`
  );

  const insertSupplier = db.prepare(
    `INSERT INTO suppliers (id, name, phone, email, address, company, notes) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  const run = db.transaction(() => {
    for (const p of DEMO_PRODUCTS) {
      const wholesale = Math.round(p.sell * 0.92 * 100) / 100;
      insertProduct.run(
        uuidv4(),
        p.name,
        p.sku,
        p.barcode,
        '',
        'Pcs',
        'Demo Brand',
        p.cost,
        p.sell,
        wholesale,
        p.stock,
        5,
        0,
        p.category,
        DEMO_DESC_MARKER,
        '',
        null
      );
    }
    for (const c of DEMO_CUSTOMERS) {
      insertCustomer.run(uuidv4(), c.name, c.email || null, c.phone, c.address || null);
    }
    for (const s of DEMO_SUPPLIERS) {
      insertSupplier.run(
        uuidv4(),
        s.name,
        s.phone,
        s.email || null,
        s.address || null,
        'Demo',
        DEMO_DESC_MARKER
      );
    }
  });

  run();
  return { alreadyLoaded: false, ...getDemoStatus(db) };
}

export function isDemoProductPayload(p) {
  const sku = String(p?.sku || '');
  const desc = String(p?.description || '');
  const name = String(p?.name || '');
  return (
    sku.startsWith(DEMO_SKU_PREFIX) ||
    desc === DEMO_DESC_MARKER ||
    name.includes(DEMO_NAME_MARKER)
  );
}

export function isDemoCustomerPayload(c) {
  const phone = String(c?.phone || '');
  const name = String(c?.name || '');
  return phone.startsWith(DEMO_CUSTOMER_PHONE_PREFIX) || name.includes(DEMO_NAME_MARKER);
}

export function isDemoSupplierPayload(s) {
  const phone = String(s?.phone || '');
  const notes = String(s?.notes || '');
  const name = String(s?.name || '');
  return (
    phone === DEMO_SUPPLIER_PHONE ||
    notes === DEMO_DESC_MARKER ||
    name.includes('Demo Wholesale') ||
    name.includes(DEMO_NAME_MARKER)
  );
}

export function countNonDemoProducts(db) {
  const row = db
    .prepare(
      `SELECT COUNT(*) as c FROM products
       WHERE sku NOT LIKE ?
         AND IFNULL(description,'') != ?
         AND name NOT LIKE ?`
    )
    .get(`${DEMO_SKU_PREFIX}%`, DEMO_DESC_MARKER, `%${DEMO_NAME_MARKER}%`);
  return Number(row?.c) || 0;
}

/**
 * Removes demo catalog + related transactional docs.
 * Day Close saved summaries are left as historical snapshots.
 */
export function clearDemoCatalog(db) {
  const status = getDemoStatus(db);
  if (!status.loaded) {
    return { cleared: false, reason: 'No demo data loaded', ...status };
  }

  const demoProductIds = loadDemoProductIds(db);
  const demoCustomerIds = loadDemoCustomerIds(db);
  const demoSupplierIds = loadDemoSupplierIds(db);
  const demoInvoiceIds = collectDemoInvoiceIds(db, demoProductIds, demoCustomerIds);
  const demoPurchaseIds = collectDemoPurchaseIds(db, demoProductIds, demoSupplierIds);
  const demoQuotationIds = collectDemoQuotationIds(db, demoProductIds, demoCustomerIds);
  const demoReturnIds = collectDemoReturnIds(db, demoProductIds, demoCustomerIds, demoInvoiceIds);
  const demoPurchaseReturnIds = collectDemoPurchaseReturnIds(db, demoProductIds, demoSupplierIds);
  const demoHeldIds = collectDemoHeldIds(db, demoProductIds, demoCustomerIds);

  let removedInvoices = 0;
  let removedReturns = 0;
  let removedPurchases = 0;
  let removedPurchaseReturns = 0;
  let removedQuotations = 0;
  let removedAdjustments = 0;
  let removedHeld = 0;
  let removedCreditPayments = 0;
  let removedSupplierPayments = 0;

  const run = db.transaction(() => {
    if (demoReturnIds.length) {
      const del = db.prepare('DELETE FROM returns WHERE id = ?');
      for (const id of demoReturnIds) removedReturns += del.run(id).changes || 0;
    }

    if (tableExists(db, 'credit_payments')) {
      for (const row of db.prepare('SELECT id, customer_id, customer_name FROM credit_payments').all()) {
        if (
          (row.customer_id && demoCustomerIds.has(String(row.customer_id))) ||
          nameLooksDemo(row.customer_name)
        ) {
          removedCreditPayments +=
            db.prepare('DELETE FROM credit_payments WHERE id = ?').run(row.id).changes || 0;
        }
      }
    }

    if (demoInvoiceIds.length) {
      const del = db.prepare('DELETE FROM invoices WHERE id = ?');
      for (const id of demoInvoiceIds) removedInvoices += del.run(id).changes || 0;
    }

    if (demoQuotationIds.length) {
      const del = db.prepare('DELETE FROM quotations WHERE id = ?');
      for (const id of demoQuotationIds) removedQuotations += del.run(id).changes || 0;
    }

    if (tableExists(db, 'stock_adjustments')) {
      if (demoProductIds.size) {
        const placeholders = [...demoProductIds].map(() => '?').join(',');
        removedAdjustments +=
          db
            .prepare(
              `DELETE FROM stock_adjustments
               WHERE product_name LIKE ? OR product_id IN (${placeholders})`
            )
            .run(`%${DEMO_NAME_MARKER}%`, ...demoProductIds).changes || 0;
      } else {
        removedAdjustments +=
          db
            .prepare(`DELETE FROM stock_adjustments WHERE product_name LIKE ?`)
            .run(`%${DEMO_NAME_MARKER}%`).changes || 0;
      }
    }

    if (tableExists(db, 'product_batches') && demoProductIds.size) {
      const placeholders = [...demoProductIds].map(() => '?').join(',');
      db.prepare(`DELETE FROM product_batches WHERE product_id IN (${placeholders})`).run(
        ...demoProductIds
      );
    }

    if (demoPurchaseReturnIds.length) {
      const del = db.prepare('DELETE FROM purchase_returns WHERE id = ?');
      for (const id of demoPurchaseReturnIds) {
        removedPurchaseReturns += del.run(id).changes || 0;
      }
    }

    if (demoPurchaseIds.length) {
      const del = db.prepare('DELETE FROM purchases WHERE id = ?');
      for (const id of demoPurchaseIds) removedPurchases += del.run(id).changes || 0;
    }

    if (tableExists(db, 'supplier_payments')) {
      for (const row of db.prepare('SELECT id, supplier_id, supplier_name FROM supplier_payments').all()) {
        if (
          (row.supplier_id && demoSupplierIds.has(String(row.supplier_id))) ||
          supplierNameLooksDemo(row.supplier_name)
        ) {
          removedSupplierPayments +=
            db.prepare('DELETE FROM supplier_payments WHERE id = ?').run(row.id).changes || 0;
        }
      }
    }

    if (demoHeldIds.length) {
      const del = db.prepare('DELETE FROM held_bills WHERE id = ?');
      for (const id of demoHeldIds) removedHeld += del.run(id).changes || 0;
    }

    db.prepare(
      `DELETE FROM products
       WHERE sku LIKE ? OR IFNULL(description,'') = ? OR name LIKE ?`
    ).run(`${DEMO_SKU_PREFIX}%`, DEMO_DESC_MARKER, `%${DEMO_NAME_MARKER}%`);

    db.prepare(`DELETE FROM customers WHERE phone LIKE ? OR name LIKE ?`).run(
      `${DEMO_CUSTOMER_PHONE_PREFIX}%`,
      `%${DEMO_NAME_MARKER}%`
    );

    db.prepare(
      `DELETE FROM suppliers WHERE phone = ? OR IFNULL(notes,'') = ? OR name LIKE ?`
    ).run(DEMO_SUPPLIER_PHONE, DEMO_DESC_MARKER, '%Demo Wholesale%');
  });

  run();

  return {
    cleared: true,
    removedInvoices,
    removedReturns,
    removedPurchases,
    removedPurchaseReturns,
    removedQuotations,
    removedAdjustments,
    removedHeld,
    removedCreditPayments,
    removedSupplierPayments,
    ...getDemoStatus(db),
  };
}
