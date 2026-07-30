export { CURRENT_SCHEMA_VERSION } from './migrate/shared.js';

import { isSqliteProvider, isPostgresqlProvider } from './dbProvider.js';
import { runSqliteMigrations, readCurrentSchemaVersion as readSqliteVersion } from './migrate/sqlite.js';
import {
  runPostgresqlMigrations,
  readCurrentSchemaVersion as readPostgresqlVersion,
} from './migrate/postgresql.js';

/**
 * Provider-aware migration entry point. Only adapter modules branch on provider.
 * @param {import('@prisma/client').PrismaClient} prisma
 * @param {{ provider: 'sqlite' | 'postgresql', dbPath?: string | null }} options
 */
export async function runMigrations(prisma, options = {}) {
  const provider = options.provider ?? 'sqlite';
  const dbPath = options.dbPath ?? null;

  if (isSqliteProvider(provider)) {
    return runSqliteMigrations(prisma, dbPath);
  }
  if (isPostgresqlProvider(provider)) {
    return runPostgresqlMigrations(prisma);
  }
  throw new Error(`Unsupported database provider for migrations: ${provider}`);
}

export async function readCurrentSchemaVersionForProvider(prisma, provider) {
  if (isPostgresqlProvider(provider)) return readPostgresqlVersion(prisma);
  return readSqliteVersion(prisma);
}
