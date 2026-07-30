/**
 * No-op: backend no longer ships native SQLite modules (Prisma query engine only).
 * Kept so existing npm scripts and Electron dev hooks do not break.
 */
console.log('Native SQLite module rebuild skipped (Prisma-only backend).');
