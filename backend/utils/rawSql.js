import { Prisma } from '@prisma/client';

/**
 * Convert controlled SQL with `?` placeholders into a Prisma.Sql fragment for
 * tagged $queryRaw/$executeRaw. Validates placeholder count; never interpolates
 * user values into SQL text (only Prisma.raw() wraps static SQL segments).
 */
export function bindSql(sql, params = []) {
  const text = String(sql);
  const segments = text.split('?');
  const expected = segments.length - 1;
  if (expected !== params.length) {
    throw new Error(
      `SQL placeholder mismatch: expected ${expected}, got ${params.length}`
    );
  }
  if (expected === 0) {
    return Prisma.raw(text);
  }
  const parts = [];
  for (let i = 0; i < segments.length; i++) {
    if (segments[i]) parts.push(Prisma.raw(segments[i]));
    if (i < params.length) parts.push(params[i]);
  }
  return parts.length === 1 ? parts[0] : Prisma.join(parts, '');
}

/** Run portable parameterized SELECT via $queryRaw. */
export function queryRaw(client, sql, ...params) {
  return client.$queryRaw(bindSql(sql, params));
}

/** Run portable parameterized DML via $executeRaw. */
export function executeRaw(client, sql, ...params) {
  return client.$executeRaw(bindSql(sql, params));
}
