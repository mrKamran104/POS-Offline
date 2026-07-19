import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import '../env.js';
import { getPool, query } from './pool.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const WEAK_DEFAULTS = new Set(['changeme123', 'password', 'admin', 'admin123', 'payilo']);

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const pool = getPool();
  await pool.query(sql);

  // Additive migrations for existing databases
  await pool.query(`
    ALTER TABLE licenses
    ADD COLUMN IF NOT EXISTS token_epoch INTEGER NOT NULL DEFAULT 1
  `);

  const existing = await query('SELECT COUNT(*)::int AS count FROM admin_users');
  if (existing.rows[0].count === 0) {
    const isProd = process.env.NODE_ENV === 'production';
    const email = process.env.DEFAULT_ADMIN_EMAIL || 'admin@payilo.com';
    const password = process.env.DEFAULT_ADMIN_PASSWORD;

    if (!password) {
      throw new Error(
        'DEFAULT_ADMIN_PASSWORD is required to create the first admin. Set it in .env (min 12 chars).'
      );
    }
    if (password.length < 12 || WEAK_DEFAULTS.has(password.toLowerCase())) {
      throw new Error(
        'DEFAULT_ADMIN_PASSWORD is too weak. Use at least 12 characters and avoid common defaults.'
      );
    }
    if (isProd && email === 'admin@payilo.com') {
      console.warn('Warning: using default admin email in production. Prefer DEFAULT_ADMIN_EMAIL.');
    }

    const hash = await bcrypt.hash(password, 12);
    await query(
      'INSERT INTO admin_users (email, password_hash, full_name) VALUES ($1, $2, $3)',
      [email, hash, 'Super Admin']
    );
    console.log(`Default admin created: ${email}`);
  }

  console.log('Migration complete.');
  process.exit(0);
}

migrate().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
