/**
 * Restrict backup destinations to `<dataDir>/backups/...` so loopback callers
 * cannot VACUUM/pg_dump into arbitrary filesystem paths.
 */
import path from 'path';
import fs from 'fs';

export function backupsRoot(dataDir) {
  return path.resolve(String(dataDir || ''), 'backups');
}

/**
 * @returns {{ ok: true, destPath: string } | { ok: false, error: string }}
 */
export function resolveSafeBackupPath(dataDir, destPath, { ext }) {
  const raw = String(destPath || '').trim();
  if (!raw || raw.includes('\0') || raw.includes("'")) {
    return { ok: false, error: 'Invalid backup path' };
  }
  const root = backupsRoot(dataDir);
  fs.mkdirSync(root, { recursive: true });
  const resolved = path.resolve(raw);
  const rel = path.relative(root, resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    return {
      ok: false,
      error: `Backup path must be under ${root}`,
    };
  }
  const want = String(ext || '').toLowerCase();
  if (want && !resolved.toLowerCase().endsWith(want)) {
    return { ok: false, error: `Backup file must end with ${want}` };
  }
  return { ok: true, destPath: resolved };
}
