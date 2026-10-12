import fs from 'fs';
import { queryRaw, executeRaw } from '../utils/rawSql.js';
import {
  CURRENT_SCHEMA_VERSION,
  seedDefaultSettings,
  readCurrentSchemaVersion as readVersion,
} from './shared.js';

/**
 * SQLite-only schema bootstrap and migrations.
 * PRAGMA, sqlite_master, DDL, and datetime('now') defaults belong here only.
 */
export { CURRENT_SCHEMA_VERSION };

const MIGRATION_V1_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT,
      avatar_url TEXT,
      role TEXT DEFAULT 'cashier' CHECK(role IN ('admin', 'cashier')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      permissions TEXT DEFAULT NULL,
      password_salt TEXT
    )`,
  `CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      sku TEXT UNIQUE NOT NULL,
      cost_price REAL DEFAULT 0,
      selling_price REAL DEFAULT 0,
      stock INTEGER DEFAULT 0,
      category TEXT DEFAULT '',
      description TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      expiry_date TEXT DEFAULT NULL,
      barcode TEXT DEFAULT '',
      unit TEXT DEFAULT 'Pcs',
      company TEXT DEFAULT '',
      wholesale_price REAL DEFAULT 0,
      reorder_level INTEGER DEFAULT 5,
      batch_no TEXT DEFAULT '',
      max_stock REAL DEFAULT 0,
      barcode_alt TEXT DEFAULT '',
      generic_name TEXT DEFAULT '',
      pack_size TEXT DEFAULT '',
      units_per_pack INTEGER DEFAULT 0,
      loose_qty REAL DEFAULT 0,
      location TEXT DEFAULT ''
    )`,
  `CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT,
      phone TEXT NOT NULL,
      address TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      opening_balance REAL DEFAULT 0,
      notes TEXT
    )`,
  `CREATE TABLE IF NOT EXISTS invoices (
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
      cash_amount REAL DEFAULT 0,
      card_amount REAL DEFAULT 0,
      credit_amount REAL DEFAULT 0,
      salesman TEXT DEFAULT '',
      bank_amount REAL DEFAULT 0,
      cheque_amount REAL DEFAULT 0,
      jazzcash_amount REAL DEFAULT 0,
      easypaisa_amount REAL DEFAULT 0,
      created_by TEXT,
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    )`,
  `CREATE TABLE IF NOT EXISTS invoice_settings (
      id TEXT PRIMARY KEY,
      company_name TEXT DEFAULT 'My Company',
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      footer_text TEXT DEFAULT 'Thank you for your business!',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      template_config TEXT DEFAULT '{}'
    )`,
  `CREATE TABLE IF NOT EXISTS about_settings (
      id TEXT PRIMARY KEY,
      logo_url TEXT,
      company_description TEXT,
      additional_info TEXT,
      developer_footer_html TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )`,
  `CREATE TABLE IF NOT EXISTS returns (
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
      tax REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      FOREIGN KEY (invoice_id) REFERENCES invoices(id)
    )`,
  `CREATE TABLE IF NOT EXISTS suppliers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      email TEXT,
      address TEXT,
      company TEXT DEFAULT '',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      opening_balance REAL DEFAULT 0
    )`,
  `CREATE TABLE IF NOT EXISTS purchases (
      id TEXT PRIMARY KEY,
      purchase_number TEXT UNIQUE NOT NULL,
      supplier_id TEXT,
      supplier_name TEXT NOT NULL,
      items TEXT NOT NULL DEFAULT '[]',
      subtotal REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      tax REAL DEFAULT 0,
      total REAL DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      paid_amount REAL DEFAULT 0,
      due_date TEXT,
      status TEXT DEFAULT 'unpaid',
      pay_method TEXT DEFAULT 'cash',
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    )`,
  `CREATE TABLE IF NOT EXISTS credit_payments (
      id TEXT PRIMARY KEY,
      payment_number TEXT UNIQUE NOT NULL,
      customer_id TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      amount REAL NOT NULL,
      method TEXT DEFAULT 'cash',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    )`,
  `CREATE TABLE IF NOT EXISTS day_closes (
      id TEXT PRIMARY KEY,
      business_date TEXT NOT NULL UNIQUE,
      summary TEXT NOT NULL DEFAULT '{}',
      opening_cash REAL DEFAULT 0,
      closing_cash REAL DEFAULT 0,
      notes TEXT,
      closed_by TEXT,
      closed_at TEXT DEFAULT (datetime('now'))
    )`,
  `CREATE TABLE IF NOT EXISTS purchase_returns (
      id TEXT PRIMARY KEY,
      return_number TEXT UNIQUE NOT NULL,
      purchase_id TEXT,
      purchase_number TEXT,
      supplier_id TEXT,
      supplier_name TEXT NOT NULL,
      items TEXT NOT NULL DEFAULT '[]',
      subtotal REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      tax REAL DEFAULT 0,
      total REAL DEFAULT 0,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (purchase_id) REFERENCES purchases(id),
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    )`,
  `CREATE TABLE IF NOT EXISTS supplier_payments (
      id TEXT PRIMARY KEY,
      payment_number TEXT UNIQUE NOT NULL,
      supplier_id TEXT NOT NULL,
      supplier_name TEXT NOT NULL,
      amount REAL NOT NULL,
      method TEXT DEFAULT 'cash',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      allocations TEXT,
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    )`,
  `CREATE TABLE IF NOT EXISTS stock_adjustments (
      id TEXT PRIMARY KEY,
      adjustment_number TEXT UNIQUE NOT NULL,
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      quantity_delta REAL NOT NULL,
      reason TEXT NOT NULL DEFAULT 'adjustment',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      batch_id TEXT,
      batch_no TEXT,
      expiry_date TEXT,
      unit_cost REAL DEFAULT 0,
      loss_value REAL DEFAULT 0,
      loose_qty_delta REAL DEFAULT 0,
      FOREIGN KEY (product_id) REFERENCES products(id)
    )`,
  `CREATE TABLE IF NOT EXISTS expenses (
      id TEXT PRIMARY KEY,
      expense_number TEXT UNIQUE NOT NULL,
      category TEXT NOT NULL DEFAULT 'misc',
      description TEXT NOT NULL DEFAULT '',
      amount REAL NOT NULL,
      method TEXT DEFAULT 'cash',
      expense_date TEXT NOT NULL,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    )`,
  `CREATE TABLE IF NOT EXISTS quotations (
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
    )`,
  `CREATE TABLE IF NOT EXISTS held_bills (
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
    )`,
  `CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      last_seen_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    )`,
  `CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      user_id TEXT,
      user_name TEXT,
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      entity_id TEXT,
      summary TEXT NOT NULL,
      meta TEXT
    )`,
  `CREATE TABLE IF NOT EXISTS product_batches (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      batch_no TEXT NOT NULL DEFAULT '',
      expiry_date TEXT,
      quantity REAL NOT NULL DEFAULT 0,
      cost_price REAL NOT NULL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      loose_qty REAL DEFAULT 0,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    )`,
  `CREATE INDEX IF NOT EXISTS idx_held_bills_held_at ON held_bills(held_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)`,
  `CREATE INDEX IF NOT EXISTS idx_products_barcode_alt ON products(barcode_alt)`,
  `CREATE INDEX IF NOT EXISTS idx_products_name ON products(name)`,
  `CREATE INDEX IF NOT EXISTS idx_products_generic ON products(generic_name)`,
  `CREATE INDEX IF NOT EXISTS idx_invoices_created_at ON invoices(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_invoices_customer_id ON invoices(customer_id)`,
  `CREATE INDEX IF NOT EXISTS idx_purchases_supplier_id ON purchases(supplier_id)`,
  `CREATE INDEX IF NOT EXISTS idx_purchases_created_at ON purchases(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity, entity_id)`,
  `CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_log(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_product_batches_product ON product_batches(product_id)`,
  `CREATE INDEX IF NOT EXISTS idx_product_batches_expiry ON product_batches(product_id, expiry_date)`,
];

async function getSchemaVersion(prisma) {
  const tables = await queryRaw(
    prisma,
    "SELECT name FROM sqlite_master WHERE type='table' AND name='schema_version'"
  );
  if (!tables?.length) return null;
  const rows = await queryRaw(
    prisma,
    'SELECT version FROM schema_version ORDER BY id DESC LIMIT 1'
  );
  return rows[0]?.version ?? null;
}

async function ensureSchemaVersionTable(prisma) {
  await executeRaw(
    prisma,
    `CREATE TABLE IF NOT EXISTS schema_version (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      version INTEGER NOT NULL,
      applied_at TEXT DEFAULT (datetime('now'))
    )`
  );
}

async function setSchemaVersion(prisma, version) {
  await ensureSchemaVersionTable(prisma);
  await executeRaw(prisma, 'INSERT INTO schema_version (version) VALUES (?)', version);
}

function backupDatabase(dbPath, version) {
  if (!dbPath || !fs.existsSync(dbPath)) return;
  const backupPath = `${dbPath}.backup-pre-v${version}-${Date.now()}`;
  fs.copyFileSync(dbPath, backupPath);
  console.log(`Database backup created: ${backupPath}`);
}

async function migrationV1(prisma) {
  for (const sql of MIGRATION_V1_STATEMENTS) {
    await executeRaw(prisma, sql);
  }
  await seedDefaultSettings(prisma, { executeRaw, queryRaw });
  console.log('Migration v1: baseline schema (squashed from former v1–v33)');
}

/** Drop leftover IMEI / product_units artifacts from pre-removal installs. */
async function migrationV2(prisma) {
  await executeRaw(prisma, 'DROP TABLE IF EXISTS product_units');

  const cols = await queryRaw(prisma, 'PRAGMA table_info(products)');
  const names = new Set((cols || []).map((c) => String(c.name || '')));
  for (const col of ['track_imei', 'model_key', 'product_type', 'type']) {
    if (!names.has(col)) continue;
    try {
      await executeRaw(prisma, `ALTER TABLE products DROP COLUMN ${col}`);
    } catch (err) {
      console.warn(`Migration v2: could not drop products.${col}:`, err?.message || err);
    }
  }
  console.log('Migration v2: dropped product_units and leftover IMEI product columns');
}

/** Purchase / purchase-return GST (supplier invoice tax). */
async function migrationV3(prisma) {
  for (const table of ['purchases', 'purchase_returns']) {
    const cols = await queryRaw(prisma, `PRAGMA table_info(${table})`);
    const names = new Set((cols || []).map((c) => String(c.name || '')));
    if (names.has('tax')) continue;
    await executeRaw(prisma, `ALTER TABLE ${table} ADD COLUMN tax REAL DEFAULT 0`);
  }
  console.log('Migration v3: purchases.tax + purchase_returns.tax');
}

/** Purchase orders + link from purchases. */
async function migrationV4(prisma) {
  await executeRaw(
    prisma,
    `CREATE TABLE IF NOT EXISTS purchase_orders (
      id TEXT PRIMARY KEY,
      po_number TEXT UNIQUE NOT NULL,
      supplier_id TEXT NOT NULL,
      supplier_name TEXT NOT NULL,
      items TEXT NOT NULL DEFAULT '[]',
      subtotal REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      tax REAL DEFAULT 0,
      total REAL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open',
      notes TEXT,
      expected_date TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
    )`
  );
  await executeRaw(
    prisma,
    `CREATE INDEX IF NOT EXISTS idx_purchase_orders_created_at ON purchase_orders(created_at DESC)`
  );
  await executeRaw(
    prisma,
    `CREATE INDEX IF NOT EXISTS idx_purchase_orders_supplier_id ON purchase_orders(supplier_id)`
  );
  await executeRaw(
    prisma,
    `CREATE INDEX IF NOT EXISTS idx_purchase_orders_status ON purchase_orders(status)`
  );

  const cols = await queryRaw(prisma, `PRAGMA table_info(purchases)`);
  const names = new Set((cols || []).map((c) => String(c.name || '')));
  if (!names.has('purchase_order_id')) {
    await executeRaw(prisma, `ALTER TABLE purchases ADD COLUMN purchase_order_id TEXT`);
  }
  await executeRaw(
    prisma,
    `CREATE INDEX IF NOT EXISTS idx_purchases_purchase_order_id ON purchases(purchase_order_id)`
  );
  console.log('Migration v4: purchase_orders + purchases.purchase_order_id');
}

/** Per-user bill confirm PIN (shared counter). */
async function migrationV5(prisma) {
  const cols = await queryRaw(prisma, `PRAGMA table_info(users)`);
  const names = new Set((cols || []).map((c) => String(c.name || '')));
  if (!names.has('bill_pin_hash')) {
    await executeRaw(prisma, `ALTER TABLE users ADD COLUMN bill_pin_hash TEXT`);
  }
  if (!names.has('bill_pin_salt')) {
    await executeRaw(prisma, `ALTER TABLE users ADD COLUMN bill_pin_salt TEXT`);
  }
  console.log('Migration v5: users.bill_pin_hash + users.bill_pin_salt');
}

/** Admin-assigned short numeric User ID for bill confirm (1, 2, 3…). */
async function migrationV6(prisma) {
  const cols = await queryRaw(prisma, `PRAGMA table_info(users)`);
  const names = new Set((cols || []).map((c) => String(c.name || '')));
  if (!names.has('user_code')) {
    await executeRaw(prisma, `ALTER TABLE users ADD COLUMN user_code TEXT`);
  }
  await executeRaw(
    prisma,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_user_code ON users(user_code)`
  );

  const rows = await queryRaw(
    prisma,
    `SELECT id FROM users WHERE user_code IS NULL OR TRIM(user_code) = '' ORDER BY created_at ASC, id ASC`
  );
  let next = 1;
  const used = await queryRaw(
    prisma,
    `SELECT user_code FROM users WHERE user_code IS NOT NULL AND TRIM(user_code) != ''`
  );
  const taken = new Set((used || []).map((r) => String(r.user_code)));
  for (const row of rows || []) {
    while (taken.has(String(next))) next += 1;
    const code = String(next);
    await executeRaw(prisma, `UPDATE users SET user_code = ? WHERE id = ?`, code, row.id);
    taken.add(code);
    next += 1;
  }
  console.log('Migration v6: users.user_code (+ backfill 1, 2, 3…)');
}

/** Who created the purchase bill (POS login). */
async function migrationV7(prisma) {
  const cols = await queryRaw(prisma, `PRAGMA table_info(purchases)`);
  const names = new Set((cols || []).map((c) => String(c.name || '')));
  if (!names.has('created_by')) {
    await executeRaw(prisma, `ALTER TABLE purchases ADD COLUMN created_by TEXT`);
  }
  console.log('Migration v7: purchases.created_by');
}

/** Optional per-item sale tax % (null = shop default when sale tax is on). */
async function migrationV8(prisma) {
  const cols = await queryRaw(prisma, `PRAGMA table_info(products)`);
  const names = new Set((cols || []).map((c) => String(c.name || '')));
  if (!names.has('tax_rate_percent')) {
    await executeRaw(prisma, `ALTER TABLE products ADD COLUMN tax_rate_percent REAL`);
  }
  console.log('Migration v8: products.tax_rate_percent');
}

/** On-hand stock is base Pcs (tablets); pack+loose is display only. */
async function migrationV9(prisma) {
  const { convertOnHandToBaseUnits } = await import('./stockBaseUnits.js');
  await convertOnHandToBaseUnits(prisma);
  console.log('Migration v9: on-hand stock stored as Pcs');
}

async function migrationV10(prisma) {
  const custCols = await queryRaw(prisma, `PRAGMA table_info(customers)`);
  const custNames = new Set((custCols || []).map((c) => String(c.name || '')));
  if (!custNames.has('credit_limit')) {
    await executeRaw(prisma, `ALTER TABLE customers ADD COLUMN credit_limit REAL DEFAULT 0`);
  }
  const purchCols = await queryRaw(prisma, `PRAGMA table_info(purchases)`);
  const purchNames = new Set((purchCols || []).map((c) => String(c.name || '')));
  if (!purchNames.has('supplier_invoice_no')) {
    await executeRaw(prisma, `ALTER TABLE purchases ADD COLUMN supplier_invoice_no TEXT DEFAULT ''`);
  }
  console.log('Migration v10: customers.credit_limit + purchases.supplier_invoice_no');
}

/** FBR Digital Invoicing fields on invoices. */
async function migrationV11(prisma) {
  const cols = await queryRaw(prisma, `PRAGMA table_info(invoices)`);
  const names = new Set((cols || []).map((c) => String(c.name || '')));
  if (!names.has('fbr_invoice_number')) {
    await executeRaw(prisma, `ALTER TABLE invoices ADD COLUMN fbr_invoice_number TEXT`);
  }
  if (!names.has('fbr_status')) {
    await executeRaw(prisma, `ALTER TABLE invoices ADD COLUMN fbr_status TEXT DEFAULT 'skipped'`);
  }
  if (!names.has('fbr_submitted_at')) {
    await executeRaw(prisma, `ALTER TABLE invoices ADD COLUMN fbr_submitted_at TEXT`);
  }
  if (!names.has('fbr_last_error')) {
    await executeRaw(prisma, `ALTER TABLE invoices ADD COLUMN fbr_last_error TEXT`);
  }
  if (!names.has('fbr_response')) {
    await executeRaw(prisma, `ALTER TABLE invoices ADD COLUMN fbr_response TEXT`);
  }
  await executeRaw(
    prisma,
    `CREATE INDEX IF NOT EXISTS idx_invoices_fbr_status ON invoices(fbr_status)`
  );
  console.log('Migration v11: invoices FBR Digital Invoicing columns');
}

/** Heal fractional products.stock so Prisma Int writes do not throw BigInt errors. */
async function migrationV12(prisma) {
  await executeRaw(
    prisma,
    `UPDATE products SET stock = CAST(ROUND(COALESCE(stock, 0)) AS INTEGER)
     WHERE stock IS NOT NULL AND stock != CAST(stock AS INTEGER)`
  );
  console.log('Migration v12: round fractional products.stock to integers');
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
};

async function configureSqlitePragmas(prisma) {
  await executeRaw(prisma, 'PRAGMA foreign_keys = ON');
  await queryRaw(prisma, 'PRAGMA journal_mode = WAL');
}

export async function runSqliteMigrations(prisma, dbPath) {
  await configureSqlitePragmas(prisma);

  let version = await getSchemaVersion(prisma);

  if (version != null && version > CURRENT_SCHEMA_VERSION) {
    console.log(
      `Schema version ${version} is newer than this build (v${CURRENT_SCHEMA_VERSION}) — clamping stamp only (no data re-migration)`
    );
    // Never rewind to v1: that re-ran v9 and multiplied pack stock (×pack each time).
    await setSchemaVersion(prisma, CURRENT_SCHEMA_VERSION);
    version = CURRENT_SCHEMA_VERSION;
  }

  if (version === null) version = 0;

  if (dbPath && version < CURRENT_SCHEMA_VERSION) {
    backupDatabase(dbPath, CURRENT_SCHEMA_VERSION);
  }

  while (version < CURRENT_SCHEMA_VERSION) {
    const next = version + 1;
    const fn = MIGRATIONS[next];
    if (!fn) throw new Error(`Missing migration for version ${next}`);
    console.log(`Applying database migration v${next}...`);
    await prisma.$transaction(async (tx) => {
      await fn(tx);
      await setSchemaVersion(tx, next);
    });
    version = next;
  }

  console.log(`Database schema v${version} (target v${CURRENT_SCHEMA_VERSION})`);
  return version;
}

export async function readCurrentSchemaVersion(prisma) {
  return readVersion(prisma, getSchemaVersion);
}
