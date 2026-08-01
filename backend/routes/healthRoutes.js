/**
 * Health check and app metadata routes.
 */
import {
  CURRENT_SCHEMA_VERSION,
  readCurrentSchemaVersionForProvider,
} from '../migrate.js';
import { isSqliteProvider } from '../dbProvider.js';
import { getEditionProductName } from '../shopType.js';

export function registerHealthRoutes(app, {
  prisma,
  dbProvider,
  APP_VERSION,
  dataDir,
  dbPath,
  shopTypeMode,
}) {
  app.get('/api/health', (req, res) => {
    res.json({ ok: true });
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
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });
}
