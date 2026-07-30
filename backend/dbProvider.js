import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @typedef {'sqlite' | 'postgresql'} DbProvider */

const PROVIDER_ALIASES = {
  sqlite: 'sqlite',
  postgres: 'postgresql',
  postgresql: 'postgresql',
};

const TIMESTAMP_DEFAULTS = {
  sqlite: "datetime('now')",
  postgresql: "to_char(timezone('UTC', now()), 'YYYY-MM-DD HH24:MI:SS')",
};

/**
 * Normalize DB_PROVIDER env value. Defaults to sqlite; rejects unknown values.
 * @returns {DbProvider}
 */
export function normalizeDbProvider(raw) {
  const key = String(raw ?? 'sqlite')
    .trim()
    .toLowerCase();
  const normalized = PROVIDER_ALIASES[key];
  if (!normalized) {
    throw new Error(
      `Invalid DB_PROVIDER "${raw}". Use sqlite or postgresql (postgres is accepted as an alias).`
    );
  }
  return normalized;
}

/**
 * Resolve provider from DB_PROVIDER env (default sqlite).
 * @returns {DbProvider}
 */
export function resolveDbProviderFromEnv() {
  return normalizeDbProvider(process.env.DB_PROVIDER);
}

/**
 * Read provider baked into the build at prisma generate time.
 * @returns {DbProvider}
 */
export function readBuiltDbProvider() {
  const metaPath = path.join(__dirname, 'build-metadata.json');
  if (fs.existsSync(metaPath)) {
    try {
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (meta?.dbProvider) return normalizeDbProvider(meta.dbProvider);
    } catch {
      /* fall through */
    }
  }
  const markerPath = path.join(__dirname, 'prisma', '.provider');
  if (fs.existsSync(markerPath)) {
    return normalizeDbProvider(fs.readFileSync(markerPath, 'utf8'));
  }
  return 'sqlite';
}

/**
 * Runtime provider: build metadata is authoritative; DB_PROVIDER must match when set.
 * @returns {DbProvider}
 */
export function resolveRuntimeDbProvider() {
  const built = readBuiltDbProvider();
  const envRaw = process.env.DB_PROVIDER;
  if (envRaw != null && String(envRaw).trim() !== '') {
    const fromEnv = normalizeDbProvider(envRaw);
    if (fromEnv !== built) {
      throw new Error(
        `DB_PROVIDER=${fromEnv} does not match the generated Prisma client for "${built}". ` +
          `Run "DB_PROVIDER=${fromEnv} npm run backend:prisma:generate" and restart.`
      );
    }
    return fromEnv;
  }
  return built;
}

/**
 * Provider selected for build/generate (env override or default sqlite).
 * @returns {DbProvider}
 */
export function resolveBuildDbProvider() {
  return resolveDbProviderFromEnv();
}

/**
 * Provider-specific dbgenerated() timestamp expression for schema assembly.
 * @param {DbProvider} provider
 */
export function timestampDefaultExpression(provider) {
  return TIMESTAMP_DEFAULTS[provider];
}

/**
 * Resolve SQLite database file path under POS_DATA_DIR.
 * @param {string} dataDir
 */
export function sqliteDbPath(dataDir) {
  return path.join(dataDir, 'pos.db');
}

/**
 * Resolve DATABASE_URL for PostgreSQL; required when provider is postgresql.
 * @param {DbProvider} provider
 */
export function resolveDatabaseUrl(provider) {
  if (provider === 'sqlite') return null;
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error(
      'DATABASE_URL is required when DB_PROVIDER=postgresql. ' +
        'Example: DATABASE_URL=postgresql://user:pass@localhost:5432/payilo_pos'
    );
  }
  if (!/^postgres(ql)?:\/\//i.test(url)) {
    throw new Error('DATABASE_URL must be a postgresql:// connection string.');
  }
  return url;
}

export function isSqliteProvider(provider) {
  return provider === 'sqlite';
}

export function isPostgresqlProvider(provider) {
  return provider === 'postgresql';
}
