import fs from 'fs';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';

/** Bump when adding a new migration below */
export const CURRENT_SCHEMA_VERSION = 5;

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

const MIGRATIONS = {
  1: migrationV1,
  2: migrationV2,
  3: migrationV3,
  4: migrationV4,
  5: migrationV5,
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
