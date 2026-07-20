import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

/** Bump when adding a new migration below */
export const CURRENT_SCHEMA_VERSION = 18;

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

  while (version < CURRENT_SCHEMA_VERSION) {
    const next = version + 1;
    if (dbPath) backupDatabase(dbPath, next);
    const fn = MIGRATIONS[next];
    if (!fn) {
      throw new Error(`Missing migration for version ${next}`);
    }
    console.log(`Applying database migration v${next}...`);
    fn(db);
    setSchemaVersion(db, next);
    version = next;
  }

  console.log(`Database schema v${version} (target v${CURRENT_SCHEMA_VERSION})`);
  return version;
}
