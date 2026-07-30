import fs from 'fs';
import { v4 as uuidv4 } from 'uuid';

/**
 * SQLite-only schema bootstrap and migrations — the sole provider adapter boundary.
 * PRAGMA, sqlite_master, DDL, and datetime('now') defaults belong here only.
 * Runtime code uses portable SQL (rawSql.js) and Prisma query APIs.
 *
 * Pre-release baseline: former v1–v33 chain squashed into a single schema.
 * Bump this and add migrationV2+ for any schema changes after first public share.
 */
export const CURRENT_SCHEMA_VERSION = 1;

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
      location TEXT DEFAULT '',
      track_imei INTEGER DEFAULT 0,
      model_key TEXT DEFAULT '',
      compatible_models TEXT DEFAULT '[]'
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
  `CREATE TABLE IF NOT EXISTS product_units (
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
    )`,
  `CREATE INDEX IF NOT EXISTS idx_held_bills_held_at ON held_bills(held_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_products_barcode ON products(barcode)`,
  `CREATE INDEX IF NOT EXISTS idx_products_barcode_alt ON products(barcode_alt)`,
  `CREATE INDEX IF NOT EXISTS idx_products_name ON products(name)`,
  `CREATE INDEX IF NOT EXISTS idx_products_generic ON products(generic_name)`,
  `CREATE INDEX IF NOT EXISTS idx_products_model_key ON products(model_key)`,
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
  `CREATE INDEX IF NOT EXISTS idx_product_units_product ON product_units(product_id)`,
  `CREATE INDEX IF NOT EXISTS idx_product_units_status ON product_units(product_id, status)`,
];

async function getSchemaVersion(prisma) {
  const tables = await prisma.$queryRawUnsafe(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='schema_version'"
  );
  if (!tables?.length) return null;
  const rows = await prisma.$queryRawUnsafe(
    'SELECT version FROM schema_version ORDER BY id DESC LIMIT 1'
  );
  return rows[0]?.version ?? null;
}

async function ensureSchemaVersionTable(prisma) {
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS schema_version (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      version INTEGER NOT NULL,
      applied_at TEXT DEFAULT (datetime('now'))
    )
  `);
}

async function setSchemaVersion(prisma, version) {
  await ensureSchemaVersionTable(prisma);
  await prisma.$executeRawUnsafe('INSERT INTO schema_version (version) VALUES (?)', version);
}

function backupDatabase(dbPath, version) {
  if (!dbPath || !fs.existsSync(dbPath)) return;
  const backupPath = `${dbPath}.backup-pre-v${version}-${Date.now()}`;
  fs.copyFileSync(dbPath, backupPath);
  console.log(`Database backup created: ${backupPath}`);
}

async function migrationV1(prisma) {
  for (const sql of MIGRATION_V1_STATEMENTS) {
    await prisma.$executeRawUnsafe(sql);
  }

  const invoiceSettingsExists = await prisma.$queryRawUnsafe(
    'SELECT COUNT(*) as count FROM invoice_settings'
  );
  if (Number(invoiceSettingsExists[0]?.count) === 0) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO invoice_settings (id, company_name, address, phone, email, footer_text) VALUES (?, ?, ?, ?, ?, ?)`,
      uuidv4(),
      'POS System',
      '',
      '',
      '',
      'Thank you for your business!'
    );
  }

  const aboutSettingsExists = await prisma.$queryRawUnsafe(
    'SELECT COUNT(*) as count FROM about_settings'
  );
  if (Number(aboutSettingsExists[0]?.count) === 0) {
    await prisma.$executeRawUnsafe(
      'INSERT INTO about_settings (id, company_description, additional_info) VALUES (?, ?, ?)',
      uuidv4(),
      'Welcome to our Point of Sale system.',
      null
    );
  }

  console.log('Migration v1: baseline schema (squashed from former v1–v33)');
}

const MIGRATIONS = {
  1: migrationV1,
};

async function configureSqlitePragmas(prisma) {
  await prisma.$executeRawUnsafe('PRAGMA foreign_keys = ON');
  // journal_mode returns a row — must not use $executeRawUnsafe on SQLite.
  await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL');
}

/**
 * Run pending migrations. User data in dbPath is preserved; backup before catch-up.
 */
export async function runMigrations(prisma, dbPath) {
  await configureSqlitePragmas(prisma);

  let version = await getSchemaVersion(prisma);

  if (version != null && version > CURRENT_SCHEMA_VERSION) {
    console.log(
      `Schema version ${version} is from pre-squash history; re-stamping to v${CURRENT_SCHEMA_VERSION}`
    );
    await setSchemaVersion(prisma, CURRENT_SCHEMA_VERSION);
    version = CURRENT_SCHEMA_VERSION;
  }

  if (version === null) {
    version = 0;
  }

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
  const version = await getSchemaVersion(prisma);
  return version ?? CURRENT_SCHEMA_VERSION;
}
