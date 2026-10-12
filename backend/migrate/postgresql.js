import { queryRaw, executeRaw } from '../utils/rawSql.js';
import {
  CURRENT_SCHEMA_VERSION,
  seedDefaultSettings,
  readCurrentSchemaVersion as readVersion,
} from './shared.js';
import { POSTGRESQL_BOOTSTRAP_V1_SQL } from './postgresqlBootstrap.v1.js';

/**
 * PostgreSQL-only schema bootstrap and migrations.
 * Uses checked-in SQL generated from schema.postgresql.prisma (no Prisma CLI at runtime).
 */
export { CURRENT_SCHEMA_VERSION };

async function getSchemaVersion(prisma) {
  const tables = await queryRaw(
    prisma,
    `SELECT 1 AS ok FROM information_schema.tables
     WHERE table_schema = current_schema() AND table_name = 'schema_version'
     LIMIT 1`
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
      id SERIAL PRIMARY KEY,
      version INTEGER NOT NULL,
      applied_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD HH24:MI:SS')
    )`
  );
}

async function setSchemaVersion(prisma, version) {
  await ensureSchemaVersionTable(prisma);
  await executeRaw(prisma, 'INSERT INTO schema_version (version) VALUES (?)', version);
}

/** Split Prisma migrate-diff script into executable statements. */
function splitSqlStatements(sql) {
  const statements = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let dollarTag = null;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (!inSingle && !inDouble && !dollarTag && ch === '-' && next === '-') {
      while (i < sql.length && sql[i] !== '\n') i++;
      continue;
    }

    if (!inDouble && !dollarTag && ch === "'") {
      inSingle = !inSingle;
      current += ch;
      continue;
    }
    if (!inSingle && !dollarTag && ch === '"') {
      inDouble = !inDouble;
      current += ch;
      continue;
    }

    if (!inSingle && !inDouble) {
      const match = sql.slice(i).match(/^\$([A-Za-z0-9_]*)\$/);
      if (match) {
        const tag = match[0];
        if (dollarTag === tag) {
          dollarTag = null;
          current += tag;
          i += tag.length - 1;
          continue;
        }
        if (dollarTag === null) {
          dollarTag = tag;
          current += tag;
          i += tag.length - 1;
          continue;
        }
      }
    }

    if (ch === ';' && !inSingle && !inDouble && !dollarTag) {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = '';
      continue;
    }

    current += ch;
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements.filter((s) => !/^--/.test(s));
}

async function migrationV1(prisma) {
  const statements = splitSqlStatements(POSTGRESQL_BOOTSTRAP_V1_SQL);
  for (const sql of statements) {
    if (/^CREATE TABLE.*schema_version/i.test(sql)) continue;
    await prisma.$executeRawUnsafe(sql);
  }
  await seedDefaultSettings(prisma, { executeRaw, queryRaw });
  console.log('Migration v1: PostgreSQL baseline schema');
}

/** Drop leftover IMEI / product_units artifacts from pre-removal installs. */
async function migrationV2(prisma) {
  await executeRaw(prisma, 'DROP TABLE IF EXISTS product_units');

  const cols = await queryRaw(
    prisma,
    `SELECT column_name AS name
     FROM information_schema.columns
     WHERE table_schema = current_schema() AND table_name = 'products'`
  );
  const names = new Set((cols || []).map((c) => String(c.name || '')));
  for (const col of ['track_imei', 'model_key', 'product_type', 'type']) {
    if (!names.has(col)) continue;
    try {
      await executeRaw(prisma, `ALTER TABLE products DROP COLUMN IF EXISTS "${col}"`);
    } catch (err) {
      console.warn(`Migration v2: could not drop products.${col}:`, err?.message || err);
    }
  }
  console.log('Migration v2: dropped product_units and leftover IMEI product columns');
}

/** Purchase / purchase-return GST (supplier invoice tax). */
async function migrationV3(prisma) {
  await executeRaw(
    prisma,
    'ALTER TABLE purchases ADD COLUMN IF NOT EXISTS tax DOUBLE PRECISION DEFAULT 0'
  );
  await executeRaw(
    prisma,
    'ALTER TABLE purchase_returns ADD COLUMN IF NOT EXISTS tax DOUBLE PRECISION DEFAULT 0'
  );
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
      subtotal DOUBLE PRECISION DEFAULT 0,
      discount DOUBLE PRECISION DEFAULT 0,
      tax DOUBLE PRECISION DEFAULT 0,
      total DOUBLE PRECISION DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'open',
      notes TEXT,
      expected_date TEXT,
      created_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD HH24:MI:SS'),
      updated_at TEXT DEFAULT to_char(timezone('UTC', now()), 'YYYY-MM-DD HH24:MI:SS'),
      CONSTRAINT purchase_orders_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES suppliers(id)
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
  await executeRaw(
    prisma,
    'ALTER TABLE purchases ADD COLUMN IF NOT EXISTS purchase_order_id TEXT'
  );
  await executeRaw(
    prisma,
    `CREATE INDEX IF NOT EXISTS idx_purchases_purchase_order_id ON purchases(purchase_order_id)`
  );
  console.log('Migration v4: purchase_orders + purchases.purchase_order_id');
}

/** Per-user bill confirm PIN (shared counter). */
async function migrationV5(prisma) {
  await executeRaw(prisma, 'ALTER TABLE users ADD COLUMN IF NOT EXISTS bill_pin_hash TEXT');
  await executeRaw(prisma, 'ALTER TABLE users ADD COLUMN IF NOT EXISTS bill_pin_salt TEXT');
  console.log('Migration v5: users.bill_pin_hash + users.bill_pin_salt');
}

/** Admin-assigned short numeric User ID for bill confirm (1, 2, 3…). */
async function migrationV6(prisma) {
  await executeRaw(prisma, 'ALTER TABLE users ADD COLUMN IF NOT EXISTS user_code TEXT');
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
  await executeRaw(prisma, 'ALTER TABLE purchases ADD COLUMN IF NOT EXISTS created_by TEXT');
  console.log('Migration v7: purchases.created_by');
}

/** Optional per-item sale tax % (null = shop default when sale tax is on). */
async function migrationV8(prisma) {
  await executeRaw(
    prisma,
    'ALTER TABLE products ADD COLUMN IF NOT EXISTS tax_rate_percent DOUBLE PRECISION'
  );
  console.log('Migration v8: products.tax_rate_percent');
}

/** On-hand stock is base Pcs (tablets); pack+loose is display only. */
async function migrationV9(prisma) {
  const { convertOnHandToBaseUnits } = await import('./stockBaseUnits.js');
  await convertOnHandToBaseUnits(prisma);
  console.log('Migration v9: on-hand stock stored as Pcs');
}

async function migrationV10(prisma) {
  await executeRaw(
    prisma,
    'ALTER TABLE customers ADD COLUMN IF NOT EXISTS credit_limit DOUBLE PRECISION DEFAULT 0'
  );
  await executeRaw(
    prisma,
    "ALTER TABLE purchases ADD COLUMN IF NOT EXISTS supplier_invoice_no TEXT DEFAULT ''"
  );
  console.log('Migration v10: customers.credit_limit + purchases.supplier_invoice_no');
}

async function migrationV11(prisma) {
  await executeRaw(prisma, 'ALTER TABLE invoices ADD COLUMN IF NOT EXISTS fbr_invoice_number TEXT');
  await executeRaw(
    prisma,
    "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS fbr_status TEXT DEFAULT 'skipped'"
  );
  await executeRaw(prisma, 'ALTER TABLE invoices ADD COLUMN IF NOT EXISTS fbr_submitted_at TEXT');
  await executeRaw(prisma, 'ALTER TABLE invoices ADD COLUMN IF NOT EXISTS fbr_last_error TEXT');
  await executeRaw(prisma, 'ALTER TABLE invoices ADD COLUMN IF NOT EXISTS fbr_response TEXT');
  await executeRaw(
    prisma,
    'CREATE INDEX IF NOT EXISTS idx_invoices_fbr_status ON invoices (fbr_status)'
  );
  console.log('Migration v11: invoices FBR Digital Invoicing columns');
}

/** Heal fractional products.stock so Prisma Int writes do not throw BigInt errors. */
async function migrationV12(prisma) {
  await executeRaw(
    prisma,
    `UPDATE products SET stock = ROUND(COALESCE(stock, 0))::integer
     WHERE stock IS NOT NULL AND stock <> ROUND(COALESCE(stock, 0))`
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

export async function runPostgresqlMigrations(prisma) {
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

  while (version < CURRENT_SCHEMA_VERSION) {
    const next = version + 1;
    const fn = MIGRATIONS[next];
    if (!fn) throw new Error(`Missing migration for version ${next}`);
    console.log(`Applying PostgreSQL migration v${next}...`);
    await prisma.$transaction(
      async (tx) => {
        await fn(tx);
        await setSchemaVersion(tx, next);
      },
      { timeout: 120_000 }
    );
    version = next;
  }

  console.log(`Database schema v${version} (target v${CURRENT_SCHEMA_VERSION})`);
  return version;
}

export async function readCurrentSchemaVersion(prisma) {
  return readVersion(prisma, getSchemaVersion);
}
