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
      res.json({
        appVersion: APP_VERSION,
        schemaVersion,
        targetSchemaVersion: CURRENT_SCHEMA_VERSION,
        isDesktop: process.env.IS_DESKTOP === '1',
        dataDir,
        dbProvider,
        shopTypeMode,
        shopTypeLocked: true,
        shopType: shopTypeMode,
        productName: getEditionProductName(shopTypeMode),
        ...(isSqliteProvider(dbProvider) ? { dbPath } : { databaseUrl: '[redacted]' }),
        lanListen: isLanListenEnabled(),
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/system/backup-sqlite', async (req, res) => {
    if (!isLoopbackRequest(req)) {
      return res.status(403).json({ error: 'Backup is only allowed on the main PC' });
    }
    if (!isSqliteProvider(dbProvider)) {
      return res.status(400).json({ error: 'SQLite backup is not used with PostgreSQL' });
    }
    const destPath = String(req.body?.destPath || '').trim();
    if (!destPath) return res.status(400).json({ error: 'destPath required' });
    try {
      await vacuumSqliteInto(prisma, destPath);
      res.json({ ok: true, path: destPath });
    } catch (error) {
      res.status(400).json({ error: error.message || 'Backup failed' });
    }
  });

  app.post('/api/system/backup-postgres', async (req, res) => {
    if (!isLoopbackRequest(req)) {
      return res.status(403).json({ error: 'Backup is only allowed on the main PC' });
    }
    if (!isPostgresqlProvider(dbProvider)) {
      return res.status(400).json({ error: 'PostgreSQL backup is not used with SQLite' });
    }
    const destPath = String(req.body?.destPath || '').trim();
    if (!destPath) return res.status(400).json({ error: 'destPath required' });
    try {
      await dumpPostgresToFile(process.env.DATABASE_URL, destPath);
      res.json({ ok: true, path: destPath });
    } catch (error) {
      res.status(400).json({ error: error.message || 'Backup failed' });
    }
  });
}
