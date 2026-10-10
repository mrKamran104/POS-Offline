/**
 * Health check and app metadata routes.
 */
import {
  CURRENT_SCHEMA_VERSION,
  readCurrentSchemaVersionForProvider,
} from '../migrate.js';
import { isSqliteProvider, isPostgresqlProvider } from '../dbProvider.js';
import { getEditionProductName } from '../shopType.js';
import { isLanListenEnabled, isLoopbackRequest } from '../lanAccess.js';
import { vacuumSqliteInto } from '../sqliteRuntime.js';
import { dumpPostgresToFile } from '../postgresBackup.js';
import { resolveSafeBackupPath } from '../backupPath.js';
import { assertBackupAuthorized } from '../backupAuth.js';

export function registerHealthRoutes(app, {
  prisma,
  dbProvider,
  APP_VERSION,
  dataDir,
  dbPath,
  shopTypeMode,
}) {
  app.get('/api/health', (req, res) => {
    res.json({ ok: true, lanListen: isLanListenEnabled() });
  });

  app.get('/api/app/info', async (req, res) => {
    try {
      const schemaVersion = await readCurrentSchemaVersionForProvider(prisma, dbProvider);
      const loopback = isLoopbackRequest(req);
      res.json({
        appVersion: APP_VERSION,
        schemaVersion,
        targetSchemaVersion: CURRENT_SCHEMA_VERSION,
        isDesktop: process.env.IS_DESKTOP === '1',
        dbProvider,
        shopTypeMode,
        shopTypeLocked: true,
        shopType: shopTypeMode,
        productName: getEditionProductName(shopTypeMode),
        lanListen: isLanListenEnabled(),
        // Paths only on loopback — avoid leaking filesystem layout over LAN.
        ...(loopback
          ? {
              dataDir,
              ...(isSqliteProvider(dbProvider) ? { dbPath } : { databaseUrl: '[redacted]' }),
            }
          : {}),
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/system/backup-sqlite', async (req, res) => {
    if (!isLoopbackRequest(req)) {
      return res.status(403).json({ error: 'Backup is only allowed on the main PC' });
    }
    const authz = assertBackupAuthorized(req);
    if (!authz.ok) return res.status(authz.status).json({ error: authz.error });
    if (!isSqliteProvider(dbProvider)) {
      return res.status(400).json({ error: 'SQLite backup is not used with PostgreSQL' });
    }
    const safe = resolveSafeBackupPath(dataDir, req.body?.destPath, { ext: '.db' });
    if (!safe.ok) return res.status(400).json({ error: safe.error });
    try {
      await vacuumSqliteInto(prisma, safe.destPath);
      res.json({ ok: true, path: safe.destPath });
    } catch (error) {
      res.status(400).json({ error: error.message || 'Backup failed' });
    }
  });

  app.post('/api/system/backup-postgres', async (req, res) => {
    if (!isLoopbackRequest(req)) {
      return res.status(403).json({ error: 'Backup is only allowed on the main PC' });
    }
    const authz = assertBackupAuthorized(req);
    if (!authz.ok) return res.status(authz.status).json({ error: authz.error });
    if (!isPostgresqlProvider(dbProvider)) {
      return res.status(400).json({ error: 'PostgreSQL backup is not used with SQLite' });
    }
    const safe = resolveSafeBackupPath(dataDir, req.body?.destPath, { ext: '.sql' });
    if (!safe.ok) return res.status(400).json({ error: safe.error });
    try {
      await dumpPostgresToFile(process.env.DATABASE_URL, safe.destPath);
      res.json({ ok: true, path: safe.destPath });
    } catch (error) {
      res.status(400).json({ error: error.message || 'Backup failed' });
    }
  });
}
