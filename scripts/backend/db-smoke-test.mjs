/**
 * Disposable DB smoke test — never touches backend/data/pos.db.
 *
 * Usage:
 *   node scripts/backend/db-smoke-test.mjs
 *   DB_PROVIDER=postgresql DATABASE_URL=postgresql://... node scripts/backend/db-smoke-test.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPrismaClient, verifyPrismaConnection } from '../../backend/prismaClient.js';
import { runMigrations } from '../../backend/migrate.js';
import {
  resolveRuntimeDbProvider,
  isSqliteProvider,
  sqliteDbPath,
} from '../../backend/dbProvider.js';
import { executeRaw, queryRaw } from '../../backend/utils/rawSql.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');

async function main() {
  const provider = resolveRuntimeDbProvider();
  let dataDir;
  let cleanup = () => {};

  if (isSqliteProvider(provider)) {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'payilo-pos-smoke-'));
    cleanup = () => fs.rmSync(dataDir, { recursive: true, force: true });
    console.log('SQLite smoke data dir:', dataDir);
  } else {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'payilo-pos-smoke-meta-'));
    cleanup = () => fs.rmSync(dataDir, { recursive: true, force: true });
    console.log('PostgreSQL smoke (metadata dir):', dataDir);
  }

  const { client: prisma, dbPath } = createPrismaClient({ dataDir, provider });

  try {
    await runMigrations(prisma, { provider, dbPath });
    await verifyPrismaConnection(prisma);

    const health = await queryRaw(prisma, 'SELECT 1 AS ok');
    if (Number(health[0]?.ok) !== 1) throw new Error('health SELECT failed');

    const tables = isSqliteProvider(provider)
      ? await queryRaw(
          prisma,
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        )
      : await queryRaw(
          prisma,
          `SELECT table_name AS name FROM information_schema.tables
           WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'
           ORDER BY table_name`
        );

    const tableNames = tables.map((r) => r.name);
    console.log(`Tables (${tableNames.length}):`, tableNames.join(', '));
    // Baseline after IMEI/product_units removal: 21 tables including schema_version.
    if (tableNames.length < 21) {
      throw new Error(`Expected at least 21 tables, found ${tableNames.length}`);
    }

    const settings = await queryRaw(prisma, 'SELECT COUNT(*) AS count FROM invoice_settings');
    if (Number(settings[0]?.count) < 1) throw new Error('invoice_settings seed missing');

    const productId = crypto.randomUUID();
    await executeRaw(
      prisma,
      `INSERT INTO products (id, name, sku) VALUES (?, ?, ?)`,
      productId,
      'Smoke Test Product',
      `SKU-${Date.now()}`
    );

    const customerId = crypto.randomUUID();
    await executeRaw(
      prisma,
      `INSERT INTO customers (id, name, phone) VALUES (?, ?, ?)`,
      customerId,
      'Smoke Customer',
      '03001234567'
    );

    const search = await queryRaw(
      prisma,
      `SELECT id, name FROM products WHERE LOWER(name) LIKE LOWER(?) LIMIT 5`,
      '%smoke%'
    );
    if (!search.length) throw new Error('product search failed');

    console.log(`OK: ${provider} smoke test passed (${tableNames.length} tables).`);
  } finally {
    await prisma.$disconnect();
    cleanup();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
