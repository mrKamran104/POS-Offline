/**
 * SQLite runtime: WAL, busy timeout, busy retries.
 * Only the Node server process should open pos.db.
 */

const BUSY_TIMEOUT_MS = 8000;
const BUSY_RETRIES = 4;

export function isSqliteBusyError(err) {
  const code = err?.code;
  if (code === 'P1008' || code === 'P2024' || code === 'P2034') return true;
  const msg = String(err?.message || err || '').toLowerCase();
  return (
    msg.includes('database is locked') ||
    msg.includes('sqlite_busy') ||
    msg.includes('timeout expired') ||
    /\bbusy\b/.test(msg)
  );
}

export async function applySqliteRuntimePragmas(prisma) {
  await prisma.$queryRawUnsafe('PRAGMA foreign_keys = ON');
  await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL');
  await prisma.$queryRawUnsafe(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  await prisma.$queryRawUnsafe('PRAGMA synchronous = NORMAL');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Retry short SQLITE_BUSY / lock timeouts. Does not hide other errors.
 * @param {import('@prisma/client').PrismaClient} client
 */
export function withSqliteBusyRetry(client) {
  return client.$extends({
    query: {
      async $allOperations({ args, query }) {
        let last;
        for (let attempt = 0; attempt < BUSY_RETRIES; attempt += 1) {
          try {
            return await query(args);
          } catch (err) {
            last = err;
            if (!isSqliteBusyError(err) || attempt === BUSY_RETRIES - 1) throw err;
            await sleep(40 * 2 ** attempt);
          }
        }
        throw last;
      },
    },
  });
}

/** Consistent snapshot backup (WAL-safe). destPath must not already exist. */
export async function vacuumSqliteInto(prisma, destPath) {
  const dest = String(destPath || '').trim();
  if (!dest || dest.includes('\0') || dest.includes("'")) {
    throw new Error('Invalid backup path');
  }
  if (!/\.db$/i.test(dest)) {
    throw new Error('Backup file must end with .db');
  }
  await prisma.$executeRawUnsafe(`VACUUM INTO '${dest.replace(/\\/g, '/')}'`);
}
