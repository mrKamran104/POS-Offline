import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import '../env.js';
import { getPool, query } from './pool.js';
import { validatePasswordStrength, normalizeEmail } from '../utils/passwordPolicy.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const pool = getPool();
  await pool.query(sql);

  // Additive migrations for existing databases
  await pool.query(`
    ALTER TABLE licenses
    ADD COLUMN IF NOT EXISTS token_epoch INTEGER NOT NULL DEFAULT 1
  `);
  await pool.query(`
    ALTER TABLE admin_users
    ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0
  `);
  await pool.query(`UPDATE admin_users SET email = lower(trim(email)) WHERE email <> lower(trim(email))`);

  const { ensurePlansReady } = await import('../services/planService.js');
  await ensurePlansReady();
  console.log('License plans ready.');

  const existing = await query('SELECT COUNT(*)::int AS count FROM admin_users');
  if (existing.rows[0].count === 0) {
    const isProd = process.env.NODE_ENV === 'production';
    const email = normalizeEmail(process.env.DEFAULT_ADMIN_EMAIL || 'admin@payilo.com');
    const password = process.env.DEFAULT_ADMIN_PASSWORD;

    if (!password) {
      throw new Error(
        'DEFAULT_ADMIN_PASSWORD is required to create the first admin. Set it in .env (min 12 chars).'
      );
    }
    const pwError = validatePasswordStrength(password);
    if (pwError) {
      throw new Error(`DEFAULT_ADMIN_PASSWORD rejected: ${pwError}`);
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
