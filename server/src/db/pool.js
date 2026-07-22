import '../env.js';
import pg from 'pg';

const { Pool } = pg;

let pool = null;

function buildSsl() {
  const url = process.env.DATABASE_URL || '';
  if (!url || url.includes('localhost') || url.includes('127.0.0.1')) {
    return false;
  }

  const ca = process.env.DATABASE_CA_CERT
    ? process.env.DATABASE_CA_CERT.replace(/\\n/g, '\n')
    : undefined;

  if (ca) {
    return { rejectUnauthorized: true, ca };
  }

  // Neon: prefer DATABASE_CA_CERT. Insecure SSL is opt-in via DATABASE_SSL_INSECURE=1
  // (kept for local/dev convenience; production should set a CA).
  if (url.includes('neon.tech') || process.env.DATABASE_SSL_INSECURE === '1') {
    if (process.env.NODE_ENV === 'production' && !process.env.DATABASE_CA_CERT) {
      console.warn(
        '⚠️  Postgres TLS: rejectUnauthorized=false (set DATABASE_CA_CERT for verified TLS).'
      );
    }
    return { rejectUnauthorized: false };
  }

  return { rejectUnauthorized: true };
}

export function getPool() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set. Add your Neon connection string to .env (repo root).');
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: buildSsl(),
    });
  }
  return pool;
}

export async function query(text, params) {
  const p = getPool();
  return p.query(text, params);
}

/** Run work inside a BEGIN/COMMIT transaction with a dedicated client. */
export async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* ignore rollback errors */
    }
    throw err;
  } finally {
    client.release();
  }
}
