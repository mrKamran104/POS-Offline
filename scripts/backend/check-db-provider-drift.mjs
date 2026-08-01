/**
 * Validate canonical models, checked provider schemas, adapters, and build metadata.
 * Generates each provider client in sequence; restores SQLite unless DB_PROVIDER=postgresql.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const prismaDir = path.join(root, 'backend', 'prisma');
const prismaBin = path.join(root, 'backend', 'node_modules', '.bin', 'prisma');

function fail(msg) {
  console.error(`\nDRIFT CHECK FAILED: ${msg}\n`);
  process.exit(1);
}

function run(cmd, env = {}) {
  execSync(cmd, { stdio: 'inherit', cwd: root, env: { ...process.env, ...env } });
}

function assemble(provider) {
  run(`node scripts/backend/assemble-prisma-schema.mjs --provider ${provider}`);
}

function readSchema(name) {
  return fs.readFileSync(path.join(prismaDir, name), 'utf8');
}

function normalizeForCompare(text) {
  return text.replace(/\r\n/g, '\n').trim();
}

function validateSchema(provider) {
  assemble(provider);
  const env =
    provider === 'postgresql'
      ? { DATABASE_URL: process.env.DATABASE_URL || 'postgresql://localhost:5432/payilo_pos' }
      : {};
  run(`"${prismaBin}" validate --schema backend/prisma/schema.${provider}.prisma`, env);
}

function assertCheckedSchemaMatches(provider) {
  assemble(provider);
  const expected = readSchema('schema.prisma');
  const checked = readSchema(`schema.${provider}.prisma`);
  if (normalizeForCompare(expected) !== normalizeForCompare(checked)) {
    fail(
      `schema.${provider}.prisma is out of date. Run: node scripts/backend/assemble-prisma-schema.mjs --write-all`
    );
  }
}

console.log('Checking canonical models → provider schema drift …');
run('node scripts/backend/assemble-prisma-schema.mjs --write-all');
assertCheckedSchemaMatches('sqlite');
assertCheckedSchemaMatches('postgresql');

console.log('Validating both Prisma schemas …');
validateSchema('sqlite');
validateSchema('postgresql');

const requiredFiles = [
  'backend/dbProvider.js',
  'backend/prismaClient.js',
  'backend/migrate.js',
  'backend/migrate/sqlite.js',
  'backend/migrate/postgresql.js',
  'backend/migrate/postgresqlBootstrap.v1.js',
  'backend/migrate/postgresql-bootstrap.v1.sql',
];
for (const rel of requiredFiles) {
  if (!fs.existsSync(path.join(root, rel))) {
    fail(`Missing provider adapter file: ${rel}`);
  }
}

console.log('Generating PostgreSQL bootstrap SQL …');
run('node scripts/backend/generate-postgresql-bootstrap.mjs', {
  DATABASE_URL: process.env.DATABASE_URL || 'postgresql://localhost:5432/payilo_pos',
});

const restoreProvider =
  process.env.DB_PROVIDER && String(process.env.DB_PROVIDER).trim().toLowerCase() !== 'sqlite'
    ? String(process.env.DB_PROVIDER).trim().toLowerCase() === 'postgres'
      ? 'postgresql'
      : String(process.env.DB_PROVIDER).trim().toLowerCase()
    : 'sqlite';

console.log(`Generating Prisma clients (sqlite, then postgresql) …`);
run('node scripts/backend/prisma-generate.mjs', { DB_PROVIDER: 'sqlite' });
run('node scripts/backend/prisma-generate.mjs', {
  DB_PROVIDER: 'postgresql',
  DATABASE_URL: process.env.DATABASE_URL || 'postgresql://localhost:5432/payilo_pos',
});

if (restoreProvider === 'sqlite') {
  console.log('Restoring default SQLite client …');
  run('node scripts/backend/prisma-generate.mjs');
} else {
  console.log(`Keeping ${restoreProvider} client (DB_PROVIDER set).`);
  run('node scripts/backend/prisma-generate.mjs', {
    DB_PROVIDER: restoreProvider,
    ...(restoreProvider === 'postgresql'
      ? {
          DATABASE_URL:
            process.env.DATABASE_URL || 'postgresql://localhost:5432/payilo_pos',
        }
      : {}),
  });
}

console.log('\nOK: DB provider drift check passed.\n');
