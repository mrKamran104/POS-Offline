/**
 * Loopback-only PostgreSQL dump for the main PC (pg_dump).
 */
import { spawn } from 'child_process';

export function dumpPostgresToFile(databaseUrl, destPath) {
  const url = String(databaseUrl || '').trim();
  if (!url) {
    return Promise.reject(new Error('DATABASE_URL is not set'));
  }
  const dest = String(destPath || '').trim();
  if (!dest) {
    return Promise.reject(new Error('destPath required'));
  }

  return new Promise((resolve, reject) => {
    const child = spawn(
      'pg_dump',
      ['--no-owner', '--no-acl', '--format=plain', `--file=${dest}`, url],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );
    let stderr = '';
    child.stderr.on('data', (c) => {
      stderr = `${stderr}${c}`.slice(-4000);
    });
    child.on('error', (err) => {
      if (err.code === 'ENOENT') {
        reject(
          new Error(
            'pg_dump was not found. Install PostgreSQL client tools on this PC and try again.'
          )
        );
        return;
      }
      reject(err);
    });
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
        return;
      }
      reject(new Error(stderr.trim() || `pg_dump exited with code ${code}`));
    });
  });
}
