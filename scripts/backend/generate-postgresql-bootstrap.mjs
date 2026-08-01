/**
 * Generate PostgreSQL bootstrap SQL from schema.postgresql.prisma (no runtime Prisma CLI).
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const prismaBin = path.join(root, 'backend', 'node_modules', '.bin', 'prisma');
const schemaPath = path.join(root, 'backend', 'prisma', 'schema.postgresql.prisma');
const outSql = path.join(root, 'backend', 'migrate', 'postgresql-bootstrap.v1.sql');
const outJs = path.join(root, 'backend', 'migrate', 'postgresqlBootstrap.v1.js');

if (!fs.existsSync(schemaPath)) {
  console.error('Missing schema.postgresql.prisma — run assemble with --write-all first');
  process.exit(1);
}

const url = process.env.DATABASE_URL || 'postgresql://localhost:5432/payilo_pos';

const sql = execSync(
  `"${prismaBin}" migrate diff --from-empty --to-schema-datamodel "${schemaPath}" --script`,
  {
    cwd: root,
    env: { ...process.env, DATABASE_URL: url },
    encoding: 'utf8',
  }
);

const header = `-- Auto-generated from schema.postgresql.prisma — do not edit by hand.
-- Regenerate: node scripts/backend/generate-postgresql-bootstrap.mjs
`;
const fullSql = header + sql;
fs.mkdirSync(path.dirname(outSql), { recursive: true });
fs.writeFileSync(outSql, fullSql, 'utf8');

const js = `/** Auto-generated PostgreSQL bootstrap SQL (v1). Do not edit. */
export const POSTGRESQL_BOOTSTRAP_V1_SQL = ${JSON.stringify(fullSql)};
`;
fs.writeFileSync(outJs, js, 'utf8');
console.log(`Wrote ${path.relative(root, outSql)} and ${path.relative(root, outJs)}`);
