/**
 * Build Express app + Prisma context without listening.
 * Used by server.js and backend integration tests.
 */
import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { runMigrations } from './migrate.js';
import { createPrismaClient, verifyPrismaConnection } from './prismaClient.js';
import { resolveRuntimeDbProvider, isSqliteProvider } from './dbProvider.js';
import { createLicenseMiddleware, readGateFile } from './middleware/license.js';
import { applySqliteRuntimePragmas } from './sqliteRuntime.js';
import {
  isLoopbackHttpOrigin,
  isLanListenEnabled,
  isPrivateLanHttpOrigin,
} from './lanAccess.js';
import { createTillLimitMiddleware, maxTillsFromGate, seedMainTill } from './lanTills.js';
import os from 'os';
import { resolveRuntimeShopTypeMode, isShopTypeLocked } from './shopType.js';
import { initManagerPinLockPersist } from './managerPin.js';
import { createAppContext } from './createAppContext.js';
import { registerRoutes } from './registerRoutes.js';
import { initJsreport, closeJsreport } from './services/jsreportService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * @param {{
 *   dataDir?: string,
 *   serveStatic?: boolean,
 *   APP_VERSION?: string,
 * }} [opts]
 */
export async function createApp(opts = {}) {
  const isDesktopProcess = process.env.IS_DESKTOP === '1';
  const APP_VERSION = opts.APP_VERSION || process.env.APP_VERSION || '1.0.0';
  const dataDir = opts.dataDir || process.env.POS_DATA_DIR || path.join(__dirname, 'data');
  const serveStatic = opts.serveStatic !== false;

  fs.mkdirSync(dataDir, { recursive: true });
  initManagerPinLockPersist(dataDir);

  const app = express();

  const corsAllowlist = String(process.env.CORS_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (isLoopbackHttpOrigin(origin)) return callback(null, true);
        if (isLanListenEnabled() && isPrivateLanHttpOrigin(origin)) {
          return callback(null, true);
        }
        if (!isDesktopProcess && corsAllowlist.includes(origin)) {
          return callback(null, true);
        }
        return callback(null, false);
      },
    })
  );
  // Logo uploads use a dedicated route with its own size check; keep API bodies modest.
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: false, limit: '2mb' }));
  app.use('/api', createLicenseMiddleware(dataDir));
  app.use(
    '/api',
    createTillLimitMiddleware(dataDir, () => maxTillsFromGate(readGateFile(dataDir)))
  );
  seedMainTill(dataDir, process.env.POS_DEVICE_ID, {
    hostname: process.env.POS_DEVICE_LABEL || os.hostname(),
    fingerprintHash: process.env.POS_DEVICE_FP || '',
  });

  const dbProvider = resolveRuntimeDbProvider();
  const shopTypeMode = resolveRuntimeShopTypeMode();
  const shopTypeLocked = isShopTypeLocked(shopTypeMode);
  const { client: prisma, dbPath } = createPrismaClient({
    dataDir,
    provider: dbProvider,
  });

  await runMigrations(prisma, { provider: dbProvider, dbPath });
  if (isSqliteProvider(dbProvider)) {
    await applySqliteRuntimePragmas(prisma);
  }
  await verifyPrismaConnection(prisma);

  const ctx = createAppContext({ prisma, shopTypeMode, shopTypeLocked, dataDir });
  await ctx.refreshTemplateConfigCache();

  registerRoutes(app, ctx, { APP_VERSION, dbProvider, dbPath });

  await initJsreport().catch((err) => {
    console.error('[jsreport] init failed — HTML reports will fall back if client handles it:', err.message);
  });

  if (serveStatic) {
    const distPath = process.env.DIST_PATH || path.join(__dirname, '..', 'dist');
    const indexHtml = path.join(distPath, 'index.html');
    if (fs.existsSync(indexHtml)) {
      app.use(express.static(distPath));
      app.get(/^(?!\/api).*/, (req, res) => {
        res.sendFile(indexHtml);
      });
    } else if (process.env.IS_DESKTOP !== '1') {
      app.get('/', (req, res) => {
        res.type('html').send(`
          <!DOCTYPE html>
          <html><body style="font-family:sans-serif;padding:2rem">
            <h1>POS API Server</h1>
            <p>Backend is running. Open the app UI at:
              <a href="http://localhost:8080"><strong>http://localhost:8080</strong></a>
            </p>
          </body></html>
        `);
      });
    }
  }

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    const status = Number(err?.statusCode || err?.status || 500);
    const message =
      typeof err?.message === 'string' && err.message.trim()
        ? err.message
        : 'Internal server error';
    if (status >= 500) {
      console.error('[api]', req.method, req.path, err);
    }
    res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
  });

  return {
    app,
    ctx,
    prisma,
    dbPath,
    dbProvider,
    shopTypeMode,
    dataDir,
    isSqlite: isSqliteProvider(dbProvider),
    async close() {
      await closeJsreport().catch(() => {});
      await prisma.$disconnect().catch(() => {});
    },
  };
}
