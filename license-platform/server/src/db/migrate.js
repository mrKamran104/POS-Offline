import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import { getPool, query } from './pool.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function migrate() {
  const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const pool = getPool();
  await pool.query(sql);

  const existing = await query('SELECT COUNT(*)::int AS count FROM admin_users');
  if (existing.rows[0].count === 0) {
    const email = process.env.DEFAULT_ADMIN_EMAIL || 'admin@payilo.com';
    const password = process.env.DEFAULT_ADMIN_PASSWORD || 'changeme123';
    const hash = await bcrypt.hash(password, 10);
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
