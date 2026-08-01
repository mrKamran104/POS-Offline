/**
 * Assemble provider-specific Prisma schemas from backend/prisma/models.prisma.
 *
 * Usage:
 *   node scripts/backend/assemble-prisma-schema.mjs [--provider sqlite|postgresql] [--write-all]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalizeDbProvider,
  timestampDefaultExpression,
} from '../../backend/dbProvider.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const prismaDir = path.join(root, 'backend', 'prisma');
const modelsPath = path.join(prismaDir, 'models.prisma');

const GENERATOR_BLOCK = `generator client {
  provider = "prisma-client-js"
  // Electron ships backend-dist from the build machine — generate engines for
  // every installer target (mac Intel/ARM, Windows, Linux AppImage).
  binaryTargets = ["native", "darwin", "darwin-arm64", "windows", "debian-openssl-3.0.x"]
}
`;

function datasourceBlock(provider) {
  if (provider === 'sqlite') {
    return `datasource db {
  provider = "sqlite"
  // CLI default only. Desktop runtime overrides this with POS_DATA_DIR/pos.db.
  url      = "file:../data/pos.db"
}
`;
  }
  return `datasource db {
  provider = "postgresql"
  // CLI default only. Runtime uses DATABASE_URL.
  url      = env("DATABASE_URL")
}
`;
}

function assembleSchema(provider, modelsText) {
  const ts = timestampDefaultExpression(provider);
  const body = modelsText.replaceAll('{{TIMESTAMP_NOW}}', ts);
  return `${GENERATOR_BLOCK}\n${datasourceBlock(provider)}\n${body.trim()}\n`;
}

function parseArgs() {
  const args = process.argv.slice(2);
  let provider = process.env.DB_PROVIDER || 'sqlite';
  let writeAll = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--provider' && args[i + 1]) {
      provider = args[++i];
    } else if (args[i] === '--write-all') {
      writeAll = true;
    }
  }
  return { provider: normalizeDbProvider(provider), writeAll };
}

function writeSchema(provider, content) {
  const filename = provider === 'sqlite' ? 'schema.sqlite.prisma' : 'schema.postgresql.prisma';
  fs.writeFileSync(path.join(prismaDir, filename), content, 'utf8');
}

const modelsText = fs.readFileSync(modelsPath, 'utf8');
const { provider, writeAll } = parseArgs();

if (writeAll) {
  for (const p of ['sqlite', 'postgresql']) {
    writeSchema(p, assembleSchema(p, modelsText));
  }
  console.log('Wrote schema.sqlite.prisma and schema.postgresql.prisma');
} else {
  writeSchema(provider, assembleSchema(provider, modelsText));
}

const activeName = provider === 'sqlite' ? 'schema.sqlite.prisma' : 'schema.postgresql.prisma';
const activePath = path.join(prismaDir, activeName);
fs.copyFileSync(activePath, path.join(prismaDir, 'schema.prisma'));
console.log(`Active schema: prisma/schema.prisma ← ${activeName}`);
