import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { backupsRoot, resolveSafeBackupPath } from '../backupPath.js';

describe('resolveSafeBackupPath', () => {
  let dataDir;

  beforeEach(() => {
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'payilo-backup-path-'));
  });

  afterEach(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  it('accepts a file under dataDir/backups', () => {
    const dest = path.join(backupsRoot(dataDir), 'snap.db');
    const safe = resolveSafeBackupPath(dataDir, dest, { ext: '.db' });
    expect(safe.ok).toBe(true);
    expect(safe.destPath).toBe(path.resolve(dest));
    expect(fs.existsSync(backupsRoot(dataDir))).toBe(true);
  });

  it('rejects paths outside backups root', () => {
    const dest = path.join(dataDir, 'escape.db');
    const safe = resolveSafeBackupPath(dataDir, dest, { ext: '.db' });
    expect(safe.ok).toBe(false);
    expect(safe.error).toMatch(/must be under/i);
  });

  it('rejects wrong extension', () => {
    const dest = path.join(backupsRoot(dataDir), 'snap.sql');
    const safe = resolveSafeBackupPath(dataDir, dest, { ext: '.db' });
    expect(safe.ok).toBe(false);
    expect(safe.error).toMatch(/\.db/i);
  });

  it('rejects path with single quote', () => {
    const dest = path.join(backupsRoot(dataDir), "evil'.db");
    const safe = resolveSafeBackupPath(dataDir, dest, { ext: '.db' });
    expect(safe.ok).toBe(false);
  });
});
