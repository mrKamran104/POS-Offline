/**
 * Provider-aware Prisma generate: assemble schema, generate client, write build metadata.
 *
 * Usage:
 *   node scripts/backend/prisma-generate.mjs
 *   DB_PROVIDER=postgresql DATABASE_URL=postgresql://... node scripts/backend/prisma-generate.mjs
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveBuildDbProvider,
  resolveDatabaseUrl,
} from '../../backend/dbProvider.js';
import { resolveShopTypeModeFromEnv } from '../../backend/shopType.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const prismaBin = path.join(root, 'backend', 'node_modules', '.bin', 'prisma');
const backendDir = path.join(root, 'backend');
const prismaDir = path.join(backendDir, 'prisma');

function runNode(relScript, args = '', env = {}) {
  const cmd = `node ${path.join('scripts', 'backend', relScript)}${args ? ` ${args}` : ''}`;
  console.log(`> ${cmd}`);
  execSync(cmd, {
    stdio: 'inherit',
    cwd: root,
    env: { ...process.env, ...env },
  });
}

function run(cmd, env = {}) {
  console.log(`> ${cmd}`);
  execSync(cmd, {
    stdio: 'inherit',
    cwd: root,
    env: { ...process.env, ...env },
  });
}

const provider = resolveBuildDbProvider();
if (provider === 'postgresql') {
  resolveDatabaseUrl(provider);
}

runNode('assemble-prisma-schema.mjs', `--provider ${provider} --write-all`);

const generateEnv =
  provider === 'postgresql'
    ? { DATABASE_URL: process.env.DATABASE_URL || 'postgresql://localhost:5432/payilo_pos' }
    : {};

run(`"${prismaBin}" generate --schema backend/prisma/schema.prisma`, generateEnv);

fs.writeFileSync(path.join(prismaDir, '.provider'), `${provider}\n`, 'utf8');

const shopTypeMode = resolveShopTypeModeFromEnv();

const metadata = {
  dbProvider: provider,
  shopTypeMode,
  generatedAt: new Date().toISOString(),
  prismaVersion: '6.19.3',
};
fs.writeFileSync(
  path.join(backendDir, 'build-metadata.json'),
  `${JSON.stringify(metadata, null, 2)}\n`,
  'utf8'
);

if (provider === 'postgresql') {
  runNode('generate-postgresql-bootstrap.mjs');
}

console.log(`OK: Prisma client generated for ${provider} (SHOP_TYPE=${shopTypeMode})`);
