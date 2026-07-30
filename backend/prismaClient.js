import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Prisma, PrismaClient } from '@prisma/client';
import {
  resolveRuntimeDbProvider,
  resolveDatabaseUrl,
  isSqliteProvider,
  isPostgresqlProvider,
  sqliteDbPath,
  readBuiltDbProvider,
} from './dbProvider.js';

/**
 * Prisma accepts SQLite URLs rather than plain filesystem paths. Converting
 * through pathToFileURL keeps spaces and Windows drive letters safe.
 */
export function sqliteDatasourceUrl(dbPath) {
  return pathToFileURL(path.resolve(dbPath)).href;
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
    return {
      provider,
      dbPath,
      databaseUrl: sqliteDatasourceUrl(dbPath),
      client: new PrismaClient({
        datasources: { db: { url: sqliteDatasourceUrl(dbPath) } },
        log,
      }),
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
