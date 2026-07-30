import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Prisma, PrismaClient } from '@prisma/client';

/**
 * Prisma accepts SQLite URLs rather than plain filesystem paths. Converting
 * through pathToFileURL keeps spaces and Windows drive letters safe.
 */
export function sqliteDatasourceUrl(dbPath) {
  return pathToFileURL(path.resolve(dbPath)).href;
}

/**
 * Prisma SQLite client factory for the POS backend.
 */
export function createPrismaClient(dbPath) {
  return new PrismaClient({
    datasources: {
      db: {
        url: sqliteDatasourceUrl(dbPath),
      },
    },
    log: process.env.PRISMA_QUERY_LOG === '1' ? ['query', 'warn', 'error'] : ['warn', 'error'],
  });
}

export async function verifyPrismaConnection(prisma) {
  await prisma.$queryRaw(Prisma.sql`SELECT 1`);
}
