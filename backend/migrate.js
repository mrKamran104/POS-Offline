import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

/** Bump when adding a new migration below */
export const CURRENT_SCHEMA_VERSION = 33;

function getSchemaVersion(db) {
  const table = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='schema_version'")
    .get();
  if (!table) return null;
  const row = db.prepare('SELECT version FROM schema_version ORDER BY id DESC LIMIT 1').get();
  return row?.version ?? null;
}

function setSchemaVersion(db, version) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_version (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      version INTEGER NOT NULL,
      applied_at TEXT DEFAULT (datetime('now'))
    )
  `);
  db.prepare('INSERT INTO schema_version (version) VALUES (?)').run(version);
}

function inferLegacyVersion(db) {
  const returns = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='returns'")
    .get();
  if (returns) return 3;

  const users = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
  if (users?.sql?.includes("'user'")) return 1;

  const products = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='products'")
    .get();
  if (products) return 2;

  return 0;
}

function backupDatabase(dbPath, version) {
  if (!fs.existsSync(dbPath)) return;
  const backupPath = `${dbPath}.backup-pre-v${version}-${Date.now()}`;
  fs.copyFileSync(dbPath, backupPath);
  console.log(`Database backup created: ${backupPath}`);
}

function migrationV1(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT,
      avatar_url TEXT,
      role TEXT DEFAULT 'cashier' CHECK(role IN ('admin', 'cashier')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      sku TEXT UNIQUE NOT NULL,
      cost_price REAL DEFAULT 0,
      selling_price REAL DEFAULT 0,
      stock INTEGER DEFAULT 0,
      category TEXT DEFAULT '',
      description TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT,
      phone TEXT NOT NULL,
      address TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      invoice_number TEXT UNIQUE NOT NULL,
      customer_id TEXT,
      customer_name TEXT NOT NULL,
      items TEXT NOT NULL DEFAULT '[]',
      subtotal REAL DEFAULT 0,
      tax REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      total REAL DEFAULT 0,
      profit REAL DEFAULT 0,
      payment_method TEXT DEFAULT 'cash',
      status TEXT DEFAULT 'paid',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );

    CREATE TABLE IF NOT EXISTS invoice_settings (
      id TEXT PRIMARY KEY,
      company_name TEXT DEFAULT 'My Company',
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      footer_text TEXT DEFAULT 'Thank you for your business!',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS about_settings (
      id TEXT PRIMARY KEY,
      logo_url TEXT,
      company_description TEXT,
      additional_info TEXT,
      developer_footer_html TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);

  const invoiceSettingsExists = db.prepare('SELECT COUNT(*) as count FROM invoice_settings').get();
  if (invoiceSettingsExists.count === 0) {
    db.prepare(
      'INSERT INTO invoice_settings (id, company_name, address, phone, email, footer_text) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(uuidv4(), 'POS System', '', '', '', 'Thank you for your business!');
  }

  const aboutSettingsExists = db.prepare('SELECT COUNT(*) as count FROM about_settings').get();
  if (aboutSettingsExists.count === 0) {
    db.prepare('INSERT INTO about_settings (id, company_description, additional_info) VALUES (?, ?, ?)').run(
      uuidv4(),
      'Welcome to our Point of Sale system.',
      null
    );
  }
}

function migrationV2(db) {
  const table = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
  if (!table?.sql || !table.sql.includes("'user'")) return;

  db.exec(`
    CREATE TABLE users_new (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT,
      avatar_url TEXT,
      role TEXT DEFAULT 'cashier' CHECK(role IN ('admin', 'cashier')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
    INSERT INTO users_new (id, email, password_hash, full_name, avatar_url, role, created_at, updated_at)
    SELECT id, email, password_hash, full_name, avatar_url,
      CASE WHEN role = 'user' THEN 'cashier' ELSE role END,
      created_at, updated_at
    FROM users;
    DROP TABLE users;
    ALTER TABLE users_new RENAME TO users;
  `);
  console.log('Migration v2: user roles updated (user -> cashier)');
}

function migrationV3(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS returns (
      id TEXT PRIMARY KEY,
      return_number TEXT UNIQUE NOT NULL,
      invoice_id TEXT NOT NULL,
      invoice_number TEXT NOT NULL,
      customer_id TEXT,
      customer_name TEXT NOT NULL,
      items TEXT NOT NULL DEFAULT '[]',
      subtotal REAL DEFAULT 0,
      total REAL DEFAULT 0,
      profit_reversed REAL DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (invoice_id) REFERENCES invoices(id)
    );
  `);
}

function migrationV4(db) {
  const cols = db.prepare('PRAGMA table_info(invoice_settings)').all();
  if (!cols.some((c) => c.name === 'template_config')) {
    db.exec(`ALTER TABLE invoice_settings ADD COLUMN template_config TEXT DEFAULT '{}'`);
  }
}

function migrationV5(db) {
  const cols = db.prepare('PRAGMA table_info(users)').all();
  if (!cols.some((c) => c.name === 'permissions')) {
    db.exec(`ALTER TABLE users ADD COLUMN permissions TEXT DEFAULT NULL`);
  }
}

function migrationV6(db) {
  const cols = db.prepare('PRAGMA table_info(products)').all();
  if (!cols.some((c) => c.name === 'expiry_date')) {
    db.exec(`ALTER TABLE products ADD COLUMN expiry_date TEXT DEFAULT NULL`);
  }
}

function migrationV7(db) {
  const cols = db.prepare('PRAGMA table_info(products)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('barcode')) {
    db.exec(`ALTER TABLE products ADD COLUMN barcode TEXT DEFAULT ''`);
  }
  if (!names.has('unit')) {
    db.exec(`ALTER TABLE products ADD COLUMN unit TEXT DEFAULT 'Pcs'`);
  }
  if (!names.has('company')) {
    db.exec(`ALTER TABLE products ADD COLUMN company TEXT DEFAULT ''`);
  }
  if (!names.has('wholesale_price')) {
    db.exec(`ALTER TABLE products ADD COLUMN wholesale_price REAL DEFAULT 0`);
  }
  if (!names.has('reorder_level')) {
    db.exec(`ALTER TABLE products ADD COLUMN reorder_level INTEGER DEFAULT 5`);
  }
  if (!names.has('batch_no')) {
    db.exec(`ALTER TABLE products ADD COLUMN batch_no TEXT DEFAULT ''`);
  }
}

function migrationV8(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT,
      address TEXT,
      company TEXT DEFAULT '',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id TEXT PRIMARY KEY,
      purchase_number TEXT UNIQUE NOT NULL,
      supplier_id TEXT,
      supplier_name TEXT NOT NULL,
      items TEXT NOT NULL DEFAULT '[]',
      subtotal REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      total REAL DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    );
  `);
}

function migrationV9(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS credit_payments (
      id TEXT PRIMARY KEY,
      payment_number TEXT UNIQUE NOT NULL,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      amount REAL NOT NULL,
      method TEXT DEFAULT 'cash',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    );

    CREATE TABLE IF NOT EXISTS day_closes (
      id TEXT PRIMARY KEY,
      business_date TEXT NOT NULL UNIQUE,
      summary TEXT NOT NULL DEFAULT '{}',
      opening_cash REAL DEFAULT 0,
      closing_cash REAL DEFAULT 0,
      notes TEXT,
      closed_by TEXT,
      closed_at TEXT DEFAULT (datetime('now'))
    );
  `);
}

function migrationV10(db) {
  const cols = db.prepare('PRAGMA table_info(invoices)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('cash_amount')) {
    db.exec(`ALTER TABLE invoices ADD COLUMN cash_amount REAL DEFAULT 0`);
  }
  if (!names.has('card_amount')) {
    db.exec(`ALTER TABLE invoices ADD COLUMN card_amount REAL DEFAULT 0`);
  }
  if (!names.has('credit_amount')) {
    db.exec(`ALTER TABLE invoices ADD COLUMN credit_amount REAL DEFAULT 0`);
  }

  // Backfill splits from payment_method for legacy rows
  db.exec(`
    UPDATE invoices SET cash_amount = total, card_amount = 0, credit_amount = 0
      WHERE COALESCE(cash_amount, 0) = 0 AND COALESCE(card_amount, 0) = 0
        AND COALESCE(credit_amount, 0) = 0
        AND COALESCE(payment_method, 'cash') = 'cash';
    UPDATE invoices SET cash_amount = 0, card_amount = total, credit_amount = 0
      WHERE COALESCE(cash_amount, 0) = 0 AND COALESCE(card_amount, 0) = 0
        AND COALESCE(credit_amount, 0) = 0
        AND payment_method = 'card';
    UPDATE invoices SET cash_amount = 0, card_amount = 0, credit_amount = total
      WHERE COALESCE(cash_amount, 0) = 0 AND COALESCE(card_amount, 0) = 0
        AND COALESCE(credit_amount, 0) = 0
        AND payment_method = 'credit';
    UPDATE invoices SET cash_amount = total, card_amount = 0, credit_amount = 0
      WHERE COALESCE(cash_amount, 0) = 0 AND COALESCE(card_amount, 0) = 0
        AND COALESCE(credit_amount, 0) = 0
        AND payment_method = 'mixed';
  `);
}

function migrationV11(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS purchase_returns (
      id TEXT PRIMARY KEY,
      return_number TEXT UNIQUE NOT NULL,
      purchase_id TEXT,
      purchase_number TEXT,
      supplier_id TEXT,
      supplier_name TEXT NOT NULL,
      items TEXT NOT NULL DEFAULT '[]',
      subtotal REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      total REAL DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (purchase_id) REFERENCES purchases(id),
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    );

    CREATE TABLE IF NOT EXISTS supplier_payments (
      id TEXT PRIMARY KEY,
      payment_number TEXT UNIQUE NOT NULL,
      supplier_id TEXT NOT NULL,
      supplier_name TEXT NOT NULL,
      amount REAL NOT NULL,
      method TEXT DEFAULT 'cash',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    );

    CREATE TABLE IF NOT EXISTS stock_adjustments (
      id TEXT PRIMARY KEY,
      adjustment_number TEXT UNIQUE NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      quantity_delta REAL NOT NULL,
      reason TEXT NOT NULL DEFAULT 'adjustment',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id)
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      expense_number TEXT UNIQUE NOT NULL,
      category TEXT NOT NULL DEFAULT 'misc',
      description TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL,
      method TEXT DEFAULT 'cash',
      expense_date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS quotations (
      id TEXT PRIMARY KEY,
      quotation_number TEXT UNIQUE NOT NULL,
      customer_id TEXT,
      customer_name TEXT NOT NULL DEFAULT 'Walk-in',
      items TEXT NOT NULL DEFAULT '[]',
      subtotal REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      tax REAL DEFAULT 0,
      total REAL DEFAULT 0,
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      converted_invoice_id TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    );
  `);
}

function migrationV12(db) {
  const purchaseCols = db.prepare('PRAGMA table_info(purchases)').all();
  const purchaseNames = new Set(purchaseCols.map((c) => c.name));
  if (!purchaseNames.has('paid_amount')) {
    db.exec(`ALTER TABLE purchases ADD COLUMN paid_amount REAL DEFAULT 0`);
  }
  if (!purchaseNames.has('due_date')) {
    db.exec(`ALTER TABLE purchases ADD COLUMN due_date TEXT`);
  }
  if (!purchaseNames.has('status')) {
    db.exec(`ALTER TABLE purchases ADD COLUMN status TEXT DEFAULT 'unpaid'`);
  }

  const productCols = db.prepare('PRAGMA table_info(products)').all();
  const productNames = new Set(productCols.map((c) => c.name));
  if (!productNames.has('max_stock')) {
    db.exec(`ALTER TABLE products ADD COLUMN max_stock REAL DEFAULT 0`);
  }
  if (!productNames.has('barcode_alt')) {
    db.exec(`ALTER TABLE products ADD COLUMN barcode_alt TEXT DEFAULT ''`);
  }

  const invoiceCols = db.prepare('PRAGMA table_info(invoices)').all();
  const invoiceNames = new Set(invoiceCols.map((c) => c.name));
  if (!invoiceNames.has('salesman')) {
    db.exec(`ALTER TABLE invoices ADD COLUMN salesman TEXT DEFAULT ''`);
  }

  // Backfill purchase payment status
  db.exec(`
    UPDATE purchases SET paid_amount = 0 WHERE paid_amount IS NULL;
    UPDATE purchases SET status = CASE
      WHEN COALESCE(paid_amount, 0) <= 0 THEN 'unpaid'
      WHEN COALESCE(paid_amount, 0) + 0.001 >= COALESCE(total, 0) THEN 'paid'
      ELSE 'partial'
    END
    WHERE status IS NULL OR status = '' OR status = 'unpaid';
  `);
}

function migrationV13(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS held_bills (
      id TEXT PRIMARY KEY,
      label TEXT,
      customer_id TEXT,
      customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
      items TEXT NOT NULL DEFAULT '[]',
      discount REAL DEFAULT 0,
      price_mode TEXT NOT NULL DEFAULT 'retail',
      subtotal REAL DEFAULT 0,
      salesman TEXT DEFAULT '',
      held_at TEXT DEFAULT (datetime('now')),
      created_by TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_held_bills_held_at ON held_bills(held_at DESC);
  `);
}

function migrationV14(db) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode);
    CREATE INDEX IF NOT EXISTS idx_products_barcode_alt ON products(barcode_alt);
    CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
    CREATE INDEX IF NOT EXISTS idx_invoices_created_at ON invoices(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_invoices_customer_id ON invoices(customer_id);
    CREATE INDEX IF NOT EXISTS idx_purchases_supplier_id ON purchases(supplier_id);
    CREATE INDEX IF NOT EXISTS idx_purchases_created_at ON purchases(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);
  `);
}

function migrationV15(db) {
  const cols = db.prepare('PRAGMA table_info(users)').all();
  if (!cols.some((c) => c.name === 'password_salt')) {
    db.exec(`ALTER TABLE users ADD COLUMN password_salt TEXT`);
  }
}

function migrationV16(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      last_seen_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
  `);
}

function migrationV17(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      user_id TEXT,
      user_name TEXT,
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      entity_id TEXT,
      summary TEXT NOT NULL,
      meta TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity, entity_id);
    CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_log(user_id);
  `);
}

function migrationV18(db) {
  const cols = db.prepare('PRAGMA table_info(invoices)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('bank_amount')) {
    db.exec(`ALTER TABLE invoices ADD COLUMN bank_amount REAL DEFAULT 0`);
  }
  if (!names.has('cheque_amount')) {
    db.exec(`ALTER TABLE invoices ADD COLUMN cheque_amount REAL DEFAULT 0`);
  }
  if (!names.has('jazzcash_amount')) {
    db.exec(`ALTER TABLE invoices ADD COLUMN jazzcash_amount REAL DEFAULT 0`);
  }
  if (!names.has('easypaisa_amount')) {
    db.exec(`ALTER TABLE invoices ADD COLUMN easypaisa_amount REAL DEFAULT 0`);
  }
}

function migrationV19(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS product_batches (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      batch_no TEXT NOT NULL DEFAULT '',
      expiry_date TEXT,
      quantity REAL NOT NULL DEFAULT 0,
      cost_price REAL NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_product_batches_product ON product_batches(product_id);
    CREATE INDEX IF NOT EXISTS idx_product_batches_expiry ON product_batches(product_id, expiry_date);
  `);

  const existing = db.prepare('SELECT COUNT(*) AS c FROM product_batches').get();
  if ((existing?.c || 0) > 0) return;

  const products = db
    .prepare('SELECT id, stock, batch_no, expiry_date, cost_price FROM products WHERE stock > 0')
    .all();
  const insert = db.prepare(
    `INSERT INTO product_batches (id, product_id, batch_no, expiry_date, quantity, cost_price)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  for (const p of products) {
    insert.run(
      uuidv4(),
      p.id,
      p.batch_no || '',
      p.expiry_date || null,
      p.stock,
      p.cost_price || 0
    );
  }
  console.log(`Migration v19: backfilled ${products.length} product batch row(s)`);
}

function migrationV20(db) {
  const cols = db.prepare('PRAGMA table_info(products)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('generic_name')) {
    db.exec(`ALTER TABLE products ADD COLUMN generic_name TEXT DEFAULT ''`);
  }
  if (!names.has('pack_size')) {
    db.exec(`ALTER TABLE products ADD COLUMN pack_size TEXT DEFAULT ''`);
  }
  db.exec(`CREATE INDEX IF NOT EXISTS idx_products_generic ON products(generic_name)`);
  console.log('Migration v20: pharmacy product fields (generic_name, pack_size)');
}

function migrationV21(db) {
  const cols = db.prepare('PRAGMA table_info(stock_adjustments)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('batch_id')) {
    db.exec(`ALTER TABLE stock_adjustments ADD COLUMN batch_id TEXT`);
  }
  if (!names.has('batch_no')) {
    db.exec(`ALTER TABLE stock_adjustments ADD COLUMN batch_no TEXT`);
  }
  if (!names.has('expiry_date')) {
    db.exec(`ALTER TABLE stock_adjustments ADD COLUMN expiry_date TEXT`);
  }
  if (!names.has('unit_cost')) {
    db.exec(`ALTER TABLE stock_adjustments ADD COLUMN unit_cost REAL DEFAULT 0`);
  }
  if (!names.has('loss_value')) {
    db.exec(`ALTER TABLE stock_adjustments ADD COLUMN loss_value REAL DEFAULT 0`);
  }

  const noteRe = /\[batch:([^\]]+)\]/;
  const expired = db
    .prepare(`SELECT * FROM stock_adjustments WHERE reason = 'expired' AND quantity_delta < 0`)
    .all();
  for (const row of expired) {
    const match = String(row.notes || '').match(noteRe);
    const batchId = row.batch_id || (match ? match[1] : null);
    if (!batchId) continue;
    const batch = db.prepare('SELECT * FROM product_batches WHERE id = ?').get(batchId);
    const qty = Math.abs(Number(row.quantity_delta) || 0);
    const unitCost = Number(batch?.cost_price) || 0;
    const lossValue = qty * unitCost;
    db.prepare(
      `UPDATE stock_adjustments
       SET batch_id = ?, batch_no = ?, expiry_date = ?, unit_cost = ?, loss_value = ?
       WHERE id = ?`
    ).run(
      batchId,
      batch?.batch_no || null,
      batch?.expiry_date || null,
      unitCost,
      lossValue,
      row.id
    );
  }
  console.log('Migration v21: stock_adjustments batch/cost columns for expiry loss report');
}

function migrationV22(db) {
  const productCols = db.prepare('PRAGMA table_info(products)').all();
  const pNames = new Set(productCols.map((c) => c.name));
  if (!pNames.has('units_per_pack')) {
    db.exec(`ALTER TABLE products ADD COLUMN units_per_pack INTEGER DEFAULT 0`);
  }
  if (!pNames.has('loose_qty')) {
    db.exec(`ALTER TABLE products ADD COLUMN loose_qty REAL DEFAULT 0`);
  }

  const batchCols = db.prepare('PRAGMA table_info(product_batches)').all();
  const bNames = new Set(batchCols.map((c) => c.name));
  if (!bNames.has('loose_qty')) {
    db.exec(`ALTER TABLE product_batches ADD COLUMN loose_qty REAL DEFAULT 0`);
  }

  const products = db.prepare('SELECT id, pack_size, unit, units_per_pack FROM products').all();
  const upd = db.prepare(
    `UPDATE products SET units_per_pack = ? WHERE id = ? AND (units_per_pack IS NULL OR units_per_pack <= 0)`
  );
  for (const p of products) {
    const unit = String(p.unit || '').toLowerCase();
    if (unit !== 'strip' && unit !== 'tablet' && unit !== 'loose') continue;
    // Only accept a clean tablet-pack count like "10's" / "10s" / "10" — matches
    // resolveUnitsPerPack() in looseStock.js. A loose `/(\d+)/` here would wrongly
    // read the "20" out of a pack size like "20mg" or "100 ml" as units-per-pack.
    const m = String(p.pack_size || '').trim().match(/^(\d+)\s*'?s?\s*$/i);
    if (!m) continue;
    const n = Number(m[1]);
    if (Number.isFinite(n) && n > 1) upd.run(Math.floor(n), p.id);
  }
  console.log('Migration v22: loose tablet stock (units_per_pack, loose_qty on products & batches)');
}

function migrationV23(db) {
  const cols = db.prepare('PRAGMA table_info(stock_adjustments)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('loose_qty_delta')) {
    db.exec(`ALTER TABLE stock_adjustments ADD COLUMN loose_qty_delta REAL DEFAULT 0`);
  }
  console.log('Migration v23: stock_adjustments.loose_qty_delta for strip/loose adjustments');
}

function migrationV24(db) {
  // Merge leftover Stock Adjust ADJ/EXP-DIS/RTN batches into real named batches
  const SYN = new Set(['ADJ', 'EXP-DIS', 'RTN']);
  const productIds = db
    .prepare('SELECT DISTINCT product_id AS id FROM product_batches')
    .all()
    .map((r) => r.id);

  for (const pid of productIds) {
    const batches = db
      .prepare('SELECT * FROM product_batches WHERE product_id = ? ORDER BY created_at ASC')
      .all(pid);
    const isSynth = (bn) => {
      const t = String(bn || '').trim().toUpperCase();
      return !t || SYN.has(t);
    };
    const synth = batches.filter((b) => isSynth(b.batch_no));
    const real = batches.filter((b) => !isSynth(b.batch_no));

    for (const s of synth) {
      const qty = Number(s.quantity) || 0;
      const loose = Number(s.loose_qty) || 0;
      if (qty <= 0 && loose <= 0) {
        db.prepare('DELETE FROM product_batches WHERE id = ?').run(s.id);
        continue;
      }
      const exp = s.expiry_date ? String(s.expiry_date).slice(0, 10) : null;
      let target =
        real.find((r) => {
          const re = r.expiry_date ? String(r.expiry_date).slice(0, 10) : null;
          return re === exp;
        }) || null;
      if (!target && real.length) {
        target = [...real].sort((a, b) => {
          const ea = a.expiry_date ? String(a.expiry_date).slice(0, 10) : '9999-12-31';
          const eb = b.expiry_date ? String(b.expiry_date).slice(0, 10) : '9999-12-31';
          return ea.localeCompare(eb);
        })[0];
      }
      if (target && target.id !== s.id) {
        db.prepare(
          `UPDATE product_batches SET
             quantity = quantity + ?,
             loose_qty = COALESCE(loose_qty, 0) + ?,
             updated_at = datetime('now')
           WHERE id = ?`
        ).run(qty, loose, target.id);
        db.prepare('DELETE FROM product_batches WHERE id = ?').run(s.id);
      } else {
        const product = db.prepare('SELECT batch_no FROM products WHERE id = ?').get(pid);
        const rename =
          product?.batch_no && !isSynth(product.batch_no) ? product.batch_no : '';
        db.prepare(
          `UPDATE product_batches SET batch_no = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(rename, s.id);
        if (rename) real.push({ ...s, batch_no: rename });
      }
    }

    const left = db.prepare('SELECT * FROM product_batches WHERE product_id = ?').all(pid);
    const seen = new Map();
    for (const b of left) {
      const key = `${String(b.batch_no || '').trim()}|${
        b.expiry_date ? String(b.expiry_date).slice(0, 10) : ''
      }`;
      const prev = seen.get(key);
      if (!prev) {
        seen.set(key, b);
        continue;
      }
      db.prepare(
        `UPDATE product_batches SET
           quantity = quantity + ?,
           loose_qty = COALESCE(loose_qty, 0) + ?,
           updated_at = datetime('now')
         WHERE id = ?`
      ).run(Number(b.quantity) || 0, Number(b.loose_qty) || 0, prev.id);
      db.prepare('DELETE FROM product_batches WHERE id = ?').run(b.id);
    }

    // Resync product head batch from remaining batches
    const head = db
      .prepare(
        `SELECT * FROM product_batches
         WHERE product_id = ? AND (quantity > 0 OR COALESCE(loose_qty, 0) > 0)
         ORDER BY
           CASE WHEN expiry_date IS NULL OR expiry_date = '' THEN 1 ELSE 0 END,
           expiry_date ASC,
           created_at ASC
         LIMIT 1`
      )
      .get(pid);
    const sum = db
      .prepare(
        `SELECT COALESCE(SUM(quantity), 0) AS stock, COALESCE(SUM(loose_qty), 0) AS loose
         FROM product_batches WHERE product_id = ?`
      )
      .get(pid);
    db.prepare(
      `UPDATE products SET stock = ?, loose_qty = ?, batch_no = ?, expiry_date = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(
      Number(sum?.stock) || 0,
      Number(sum?.loose) || 0,
      head?.batch_no || '',
      head?.expiry_date || null,
      pid
    );
  }
  console.log('Migration v24: consolidated synthetic ADJ/EXP-DIS/RTN batches into real batches');
}

function migrationV25(db) {
  const supplierCols = db.prepare('PRAGMA table_info(suppliers)').all();
  const supplierNames = new Set(supplierCols.map((c) => c.name));
  if (!supplierNames.has('opening_balance')) {
    db.exec(`ALTER TABLE suppliers ADD COLUMN opening_balance REAL DEFAULT 0`);
  }

  const payCols = db.prepare('PRAGMA table_info(supplier_payments)').all();
  const payNames = new Set(payCols.map((c) => c.name));
  if (!payNames.has('allocations')) {
    db.exec(`ALTER TABLE supplier_payments ADD COLUMN allocations TEXT`);
  }

  // One-time: FIFO-allocate historical payments into purchases.paid_amount so bill status matches payables
  const payments = db
    .prepare(
      `SELECT * FROM supplier_payments
       WHERE allocations IS NULL OR allocations = '' OR allocations = '[]'
       ORDER BY created_at ASC, payment_number ASC`
    )
    .all();

  function payStatus(paid, total, returnCredit = 0) {
    const p = Number(paid) || 0;
    const t = Number(total) || 0;
    const ret = Math.max(0, Number(returnCredit) || 0);
    const netDue = Math.max(0, t - ret);
    if (netDue <= 0.001) return 'paid';
    if (p <= 0) return 'unpaid';
    if (p + 0.001 >= netDue) return 'paid';
    return 'partial';
  }

  function purchaseReturnCredit(purchaseId) {
    if (!purchaseId) return 0;
    try {
      const row = db
        .prepare(`SELECT COALESCE(SUM(total), 0) AS t FROM purchase_returns WHERE purchase_id = ?`)
        .get(purchaseId);
      return Number(row?.t) || 0;
    } catch {
      // purchase_returns table may not exist yet on very old DBs — no returns to net.
      return 0;
    }
  }

  function allocate(supplierId, amount) {
    let remaining = Number(amount) || 0;
    const purchases = db
      .prepare(
        `SELECT id, purchase_number, total, paid_amount FROM purchases
         WHERE supplier_id = ? ORDER BY created_at ASC, purchase_number ASC`
      )
      .all(supplierId);
    const allocations = [];
    for (const p of purchases) {
      if (remaining <= 0.001) break;
      const total = Number(p.total) || 0;
      const paid = Number(p.paid_amount) || 0;
      // Net already-posted purchase returns so a returned bill isn't marked
      // "unpaid" for the returned portion (historical payments would then
      // over-allocate onto it instead of the next real unpaid bill).
      const ret = purchaseReturnCredit(p.id);
      const unpaid = Math.max(0, total - paid - ret);
      if (unpaid <= 0.001) continue;
      const take = Math.min(remaining, unpaid);
      // Cap paid at net bill (total − returns), same rule as setPurchasePaid() in
      // supplierPayables.js, so a fully-returned bill can never read as overpaid.
      const nextPaid = Math.min(paid + take, Math.max(0, total - ret), total);
      db.prepare(`UPDATE purchases SET paid_amount = ?, status = ? WHERE id = ?`).run(
        nextPaid,
        payStatus(nextPaid, total, ret),
        p.id
      );
      allocations.push({
        purchaseId: p.id,
        purchaseNumber: p.purchase_number || undefined,
        amount: take,
      });
      remaining -= take;
    }
    return allocations;
  }

  for (const pay of payments) {
    const allocations = allocate(pay.supplier_id, pay.amount);
    db.prepare(`UPDATE supplier_payments SET allocations = ? WHERE id = ?`).run(
      JSON.stringify(allocations),
      pay.id
    );
  }

  console.log(
    `Migration v25: suppliers.opening_balance, supplier_payments.allocations; allocated ${payments.length} payment(s)`
  );
}

function migrationV26(db) {
  const cols = db.prepare('PRAGMA table_info(customers)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('opening_balance')) {
    db.exec(`ALTER TABLE customers ADD COLUMN opening_balance REAL DEFAULT 0`);
  }
  if (!names.has('notes')) {
    db.exec(`ALTER TABLE customers ADD COLUMN notes TEXT`);
  }
  console.log('Migration v26: customers.opening_balance + notes');
}

function migrationV27(db) {
  const cols = db.prepare('PRAGMA table_info(purchases)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('pay_method')) {
    db.exec(`ALTER TABLE purchases ADD COLUMN pay_method TEXT DEFAULT 'cash'`);
  }
  console.log('Migration v27: purchases.pay_method');
}

function migrationV28(db) {
  const cols = db.prepare('PRAGMA table_info(quotations)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('tax')) {
    db.exec(`ALTER TABLE quotations ADD COLUMN tax REAL DEFAULT 0`);
  }
  // Backfill tax from stored totals where exclusive tax was baked into total
  const rows = db.prepare('SELECT id, subtotal, discount, total, tax FROM quotations').all();
  const upd = db.prepare('UPDATE quotations SET tax = ? WHERE id = ?');
  for (const r of rows) {
    if (Number(r.tax) > 0) continue;
    const taxable = Math.max(0, (Number(r.subtotal) || 0) - (Number(r.discount) || 0));
    const tax = Math.max(0, Math.round(((Number(r.total) || 0) - taxable) * 100) / 100);
    if (tax > 0) upd.run(tax, r.id);
  }
  console.log('Migration v28: quotations.tax');
}

function migrationV29(db) {
  const cols = db.prepare('PRAGMA table_info(returns)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('tax')) {
    db.exec(`ALTER TABLE returns ADD COLUMN tax REAL DEFAULT 0`);
  }
  console.log('Migration v29: returns.tax');
}

function migrationV30(db) {
  const cols = db.prepare('PRAGMA table_info(returns)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('discount')) {
    db.exec(`ALTER TABLE returns ADD COLUMN discount REAL DEFAULT 0`);
  }
  console.log('Migration v30: returns.discount (prorated invoice discount)');
}

function migrationV31(db) {
  const cols = db.prepare('PRAGMA table_info(products)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('location')) {
    db.exec(`ALTER TABLE products ADD COLUMN location TEXT DEFAULT ''`);
  }
  console.log('Migration v31: products.location (shelf / rack / bin)');
}

function migrationV32(db) {
  const cols = db.prepare('PRAGMA table_info(invoices)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('created_by')) {
    db.exec(`ALTER TABLE invoices ADD COLUMN created_by TEXT`);
  }
  console.log('Migration v32: invoices.created_by (cashier for thermal print)');
}

function migrationV33(db) {
  const cols = db.prepare('PRAGMA table_info(products)').all();
  const names = new Set(cols.map((c) => c.name));
  if (!names.has('track_imei')) {
    db.exec(`ALTER TABLE products ADD COLUMN track_imei INTEGER DEFAULT 0`);
  }
  if (!names.has('model_key')) {
    db.exec(`ALTER TABLE products ADD COLUMN model_key TEXT DEFAULT ''`);
  }
  if (!names.has('compatible_models')) {
    db.exec(`ALTER TABLE products ADD COLUMN compatible_models TEXT DEFAULT '[]'`);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS product_units (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      imei TEXT NOT NULL UNIQUE,
      serial TEXT DEFAULT '',
      status TEXT DEFAULT 'in_stock',
      cost_price REAL DEFAULT 0,
      purchase_id TEXT,
      invoice_id TEXT,
      sold_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (product_id) REFERENCES products(id)
    )
  `);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_product_units_product ON product_units(product_id)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_product_units_status ON product_units(product_id, status)`);
  db.exec(`CREATE INDEX IF NOT EXISTS idx_products_model_key ON products(model_key)`);
  console.log('Migration v33: IMEI units + compatible models (mobile shop)');
}

const MIGRATIONS = {
  1: migrationV1,
  2: migrationV2,
  3: migrationV3,
  4: migrationV4,
  5: migrationV5,
  6: migrationV6,
  7: migrationV7,
  8: migrationV8,
  9: migrationV9,
  10: migrationV10,
  11: migrationV11,
  12: migrationV12,
  13: migrationV13,
  14: migrationV14,
  15: migrationV15,
  16: migrationV16,
  17: migrationV17,
  18: migrationV18,
  19: migrationV19,
  20: migrationV20,
  21: migrationV21,
  22: migrationV22,
  23: migrationV23,
  24: migrationV24,
  25: migrationV25,
  26: migrationV26,
  27: migrationV27,
  28: migrationV28,
  29: migrationV29,
  30: migrationV30,
  31: migrationV31,
  32: migrationV32,
  33: migrationV33,
};

/**
 * Run pending migrations. User data in dbPath is preserved; backup before each step.
 */
export function runMigrations(db, dbPath) {
  let version = getSchemaVersion(db);

  if (version === null) {
    version = inferLegacyVersion(db);
    if (version > 0) {
      setSchemaVersion(db, version);
      console.log(`Legacy database detected; schema version set to ${version}`);
    }
  }

  // One full-file backup for the whole catch-up (not once per intermediate
  // version) — otherwise a restore from v1→v33 writes dozens of identical copies.
  if (dbPath && version < CURRENT_SCHEMA_VERSION) {
    backupDatabase(dbPath, CURRENT_SCHEMA_VERSION);
  }

  while (version < CURRENT_SCHEMA_VERSION) {
    const next = version + 1;
    const fn = MIGRATIONS[next];
    if (!fn) {
      throw new Error(`Missing migration for version ${next}`);
    }
    console.log(`Applying database migration v${next}...`);
    // Run the migration + version bump atomically — a mid-migration throw would
    // otherwise leave the schema half-applied at the old version, and a retry
    // could double-apply a non-idempotent step (e.g. data backfills above).
    db.transaction(() => {
      fn(db);
      setSchemaVersion(db, next);
    })();
    version = next;
  }

  console.log(`Database schema v${version} (target v${CURRENT_SCHEMA_VERSION})`);
  return version;
}
