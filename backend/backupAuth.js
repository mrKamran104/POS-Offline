/**
 * Local backup gate: loopback alone is not enough — require POS_BACKUP_KEY
 * (Electron sets this for the backend child + sends X-Pos-Backup-Key).
 */
export function assertBackupAuthorized(req) {
  const expected = String(process.env.POS_BACKUP_KEY || '').trim();
  if (!expected) {
    // Dev/web without desktop key: allow loopback only (caller still checks loopback).
    if (process.env.IS_DESKTOP === '1') {
      return { ok: false, status: 503, error: 'Backup key is not configured' };
    }
    return { ok: true };
  }
  const got = String(req.headers['x-pos-backup-key'] || '').trim();
  if (!got || got !== expected) {
    return { ok: false, status: 401, error: 'Backup authorization required' };
  }
  return { ok: true };
}
