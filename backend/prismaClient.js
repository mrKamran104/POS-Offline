import path from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  resolveRuntimeDbProvider,
  resolveDatabaseUrl,
  isSqliteProvider,
  isPostgresqlProvider,
  sqliteDbPath,
  readBuiltDbProvider,
} from './dbProvider.js';
import { withSqliteBusyRetry } from './sqliteRuntime.js';

/**
 * Prisma's SQLite connector treats everything after `file:` as a raw filesystem
 * path, so it must NOT be percent-encoded. Electron user data folders contain a
 * space ("Payilo Pharmacy" / "Payilo Retail"), which a real file:// URL would encode as %20 and Prisma
 * would then fail to open (SQLite error 14).
 */
export function sqliteDatasourceUrl(dbPath) {
  return `file:${path.resolve(dbPath)}`;
}

/**
 * Fail fast when the generated client does not match runtime/build provider.
 */
export function assertGeneratedClientProvider(expectedProvider) {
  const built = readBuiltDbProvider();
  if (built !== expectedProvider) {
    throw new Error(
      `Prisma client was generated for "${built}" but runtime expects "${expectedProvider}". ` +
        `Run: DB_PROVIDER=${expectedProvider} npm run backend:prisma:generate`
    );
  }
}

/**
 * Provider-aware Prisma client factory for the POS backend.
 * @param {{ dataDir?: string, provider?: 'sqlite' | 'postgresql' }} [options]
 */
export function createPrismaClient(options = {}) {
  const provider = options.provider ?? resolveRuntimeDbProvider();
  assertGeneratedClientProvider(provider);

  const log =
    process.env.PRISMA_QUERY_LOG === '1' ? ['query', 'warn', 'error'] : ['warn', 'error'];

  if (isSqliteProvider(provider)) {
    const dataDir = options.dataDir;
    if (!dataDir) {
      throw new Error('createPrismaClient: dataDir is required for SQLite');
    }
    const dbPath = sqliteDbPath(dataDir);
    const url = sqliteDatasourceUrl(dbPath);
    const client = new PrismaClient({
      datasources: { db: { url } },
      log,
    });
    return {
      provider,
      dbPath,
      databaseUrl: url,
      client: withSqliteBusyRetry(client),
    };
  }

  if (isPostgresqlProvider(provider)) {
    const databaseUrl = resolveDatabaseUrl(provider);
    return {
      provider,
      dbPath: null,
      databaseUrl,
      client: new PrismaClient({
        datasources: { db: { url: databaseUrl } },
        log,
      }),
    };
  }

  throw new Error(`Unsupported database provider: ${provider}`);
}

export async function verifyPrismaConnection(prisma) {
  await prisma.$queryRaw(Prisma.sql`SELECT 1`);
}
