/**
 * Validate both provider schemas using the pinned backend Prisma CLI.
 */
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const prismaBin = path.join(root, 'backend', 'node_modules', '.bin', 'prisma');

function run(cmd, env = {}) {
  execSync(cmd, { stdio: 'inherit', cwd: root, env: { ...process.env, ...env } });
}

run(`"${prismaBin}" validate --schema backend/prisma/schema.sqlite.prisma`);
run(`"${prismaBin}" validate --schema backend/prisma/schema.postgresql.prisma`, {
  DATABASE_URL: process.env.DATABASE_URL || 'postgresql://localhost:5432/payilo_pos',
});
console.log('OK: both Prisma schemas validated');
