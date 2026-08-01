/** App-generated UTC SQL text timestamp (YYYY-MM-DD HH:MM:SS) for Prisma updates. */
export function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}
