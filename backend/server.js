import express from 'express';
import cors from 'cors';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import fs from 'fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'url';
import {
  runMigrations,
  CURRENT_SCHEMA_VERSION,
  readCurrentSchemaVersionForProvider,
} from './migrate.js';
import { createPrismaClient, verifyPrismaConnection } from './prismaClient.js';
import { resolveRuntimeDbProvider, isSqliteProvider } from './dbProvider.js';
import { createAuthRepository } from './repositories/authRepository.js';
import { createSettingsRepository } from './repositories/settingsRepository.js';
import { createCustomersRepository } from './repositories/customersRepository.js';
import { createSuppliersRepository } from './repositories/suppliersRepository.js';
import { createProductsRepository } from './repositories/productsRepository.js';
import { nextPrefixed } from './repositories/nextPrefixed.js';
import { createCommercialRepository } from './repositories/commercialRepository.js';
import { createSalesRepository } from './repositories/salesRepository.js';
import { createReportingRepository } from './repositories/reportingRepository.js';
import { createStockRepository } from './repositories/stockRepository.js';
import { createHeldBillsRepository } from './repositories/heldBillsRepository.js';
import { createAuditRepository } from './repositories/auditRepository.js';
import { createStockService } from './stockService.js';
import {
  stripInvoice,
  stripProduct,
  stripBatch,
  stripReturn,
  canReadProducts,
  canReadCustomers,
  canReadSuppliers,
  canReadInvoices,
  canPerformAction,
  canAccessPage,
} from './permissions.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { createLicenseMiddleware } from './middleware/license.js';
import { registerAbuzarRoutes } from './abuzarRoutes.js';
import { registerAuthRoutes } from './routes/authRoutes.js';
import { registerHealthRoutes } from './routes/healthRoutes.js';
import { registerProductRoutes } from './routes/productRoutes.js';
import { registerSupplierRoutes } from './routes/supplierRoutes.js';
import { registerPurchaseRoutes } from './routes/purchaseRoutes.js';
import { registerCustomerRoutes } from './routes/customerRoutes.js';
import { registerInvoiceRoutes } from './routes/invoiceRoutes.js';
import { registerReturnRoutes } from './routes/returnRoutes.js';
import { registerSettingsRoutes } from './routes/settingsRoutes.js';
import { registerCreditRoutes } from './routes/creditRoutes.js';
import { registerDayCloseRoutes } from './routes/dayCloseRoutes.js';
import { importProductsCsv } from './productImport.js';
import {
  purchasePayStatus,
  linePurchaseAmount,
  normalizePurchasePayMethod,
  createSupplierPayablesService,
} from './supplierPayables.js';
import {
  invoicePaymentSplit,
  invoiceCreditPortion,
  normalizeCreditPayMethod,
  createCustomerCreditService,
} from './customerCredit.js';
import {
  shopRangeUtcSql,
  shopRangeWhereSql,
  toDateKeyInTz as toDateKeyInTzShared,
  inShopDateRange,
  resolveReportTz,
  shopTodayKey,
} from './dateKey.js';
import { proportionalReturnTax, invoiceLineCogs, invoiceLineNetRevenue, prorateBillDiscount, saleReturnGross } from './reportHelpers.js';
import {
  resolveUnitsPerPack,
  isLooseCapableProduct,
  saleQtyToTablets,
  productTabletsAvailable,
  pickSaleUnit,
} from './looseStock.js';
import { createAuditService } from './audit.js';
import { collectChanges, withChangesMeta, changesSummarySuffix, collectNestedChanges } from './auditDiff.js';
import { buildDayCloseAuditMeta, dayCloseMetaFromRow } from './dayCloseAudit.js';
import {
  productAuditMeta,
  partyAuditMeta,
  invoiceAuditMeta,
  purchaseAuditMeta,
  returnAuditMeta,
  expenseAuditMeta,
  quotationAuditMeta,
  paymentAuditMeta,
  linesAuditMeta,
} from './auditMeta.js';
import {
  deleteLogoFile,
  findLogoFile,
  parseLogoUploadBody,
  readLogoFile,
  saveLogoFile,
  UPLOADED_LOGO_URL,
} from './logoStorage.js';
import { sanitizeInvoiceSettingsBody, sanitizeAboutSettingsBody, sanitizeTemplateConfig } from './printLimits.js';
import {
  getShopTypeDefaults,
  getShopTypePrintSeed,
  getShopTypeSeedIdentity,
  normalizeShopType,
  DEFAULT_SHOP_TYPE,
  resolveRuntimeShopTypeMode,
  isShopTypeLocked,
  resolveSetupShopType,
  enforceEditionShopType,
  upgradeStaleGeneralPrintCopy,
  resolveEditionFooterText,
  getEditionProductName,
} from './shopType.js';
import { isExpiredProduct, expiryBlockMessage, expiryMissingBlockMessage, isMissingExpiry } from './expiry.js';
import { getDefaultReorderLevel } from './stockAlerts.js';
import { parseTemplateConfig, templateShopTimezone } from './templateConfig.js';
import {
  attemptManagerPin,
  initManagerPinLockPersist,
  publicTemplateConfig,
  applyManagerPinToTemplate,
} from './managerPin.js';
import { validateSaleItemExpiry, describeExpiryOverrideItem } from './saleExpiry.js';
import { loadRootEnv } from './loadRootEnv.js';

loadRootEnv();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;
/** Loopback only — desktop POS backend must not listen on LAN. */
let HOST = process.env.HOST || '127.0.0.1';
const APP_VERSION = process.env.APP_VERSION || '1.0.0';
/** 1 admin + up to 4 cashiers */
const MAX_USERS = 5;
const MAX_CASHIERS = 4;
const isDesktopProcess = process.env.IS_DESKTOP === '1';

// Desktop builds must never expose the API on the LAN, even if HOST is mis-set.
if (isDesktopProcess && HOST !== '127.0.0.1' && HOST !== 'localhost') {
  console.warn(
    `[security] Ignoring HOST=${HOST} on desktop; binding 127.0.0.1 only.`
  );
  HOST = '127.0.0.1';
}

function isLoopbackOrigin(origin) {
  try {
    const u = new URL(origin);
    return (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

const corsAllowlist = String(process.env.CORS_ORIGIN || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// Middleware — CORS: desktop/loopback only by default; set CORS_ORIGIN for hosted web.
app.use(
  cors({
    origin(origin, callback) {
      // Same-origin / Electron / curl often omit Origin.
      if (!origin) return callback(null, true);
      if (isLoopbackOrigin(origin)) return callback(null, true);
      if (!isDesktopProcess && corsAllowlist.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
  })
);
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ extended: false, limit: '100mb' }));

// User data outside app folder (desktop updates won't overwrite shop DB)
const dataDir = process.env.POS_DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });
initManagerPinLockPersist(dataDir);

// Desktop: block /api/* until Electron writes a valid HMAC license-gate.json
app.use('/api', createLicenseMiddleware(dataDir));

// Database (Prisma) — provider locked at build time via backend/build-metadata.json
const dbProvider = resolveRuntimeDbProvider();
const shopTypeMode = resolveRuntimeShopTypeMode();
const shopTypeLocked = isShopTypeLocked(shopTypeMode);
const { client: prisma, dbPath, databaseUrl } = createPrismaClient({
  dataDir,
  provider: dbProvider,
});
const authRepository = createAuthRepository(prisma);
const settingsRepository = createSettingsRepository(prisma);
const customersRepository = createCustomersRepository(prisma);
const customerCredit = createCustomerCreditService(customersRepository);
const suppliersRepository = createSuppliersRepository(prisma);
const supplierPayables = createSupplierPayablesService(suppliersRepository);
const productsRepository = createProductsRepository(prisma);
const commercialRepository = createCommercialRepository(prisma);
const salesRepository = createSalesRepository(prisma);
const reportingRepository = createReportingRepository(prisma);
const stockRepository = createStockRepository(prisma);
const heldBillsRepository = createHeldBillsRepository(prisma);
const auditRepository = createAuditRepository(prisma);
const stockService = createStockService(prisma);
const writeAudit = createAuditService(auditRepository);

let cachedTemplateConfig = null;
let cachedShopTimezone = 'Asia/Karachi';

async function refreshTemplateConfigCache() {
  const row = await settingsRepository.getInvoiceSettings();
  let tpl = parseTemplateConfig(row?.template_config);
  if (row?.id) {
    const beforeJson = JSON.stringify(tpl);
    const beforeFooter = row.footer_text || '';
    if (shopTypeLocked) enforceEditionShopType(tpl, shopTypeMode);
    const effectiveType = shopTypeLocked
      ? shopTypeMode
      : normalizeShopType(tpl?.shopType);
    upgradeStaleGeneralPrintCopy(tpl, effectiveType);
    const footerHealed = resolveEditionFooterText(effectiveType, beforeFooter);
    const tplChanged = JSON.stringify(tpl) !== beforeJson;
    const footerChanged = footerHealed !== beforeFooter;
    if (tplChanged || footerChanged) {
      const patch = {};
      if (tplChanged) patch.template_config = JSON.stringify(tpl);
      if (footerChanged) patch.footer_text = footerHealed;
      await settingsRepository.updateInvoiceSettings(row.id, patch);
      if (tplChanged) tpl = parseTemplateConfig(JSON.stringify(tpl));
    }
  }
  cachedTemplateConfig = tpl;
  cachedShopTimezone = templateShopTimezone(cachedTemplateConfig);
  return cachedTemplateConfig;
}

async function getTemplateConfig() {
  if (!cachedTemplateConfig) await refreshTemplateConfigCache();
  return cachedTemplateConfig;
}

function getShopTimezone() {
  return cachedShopTimezone || 'Asia/Karachi';
}

/** App-generated UTC SQL text timestamp (YYYY-MM-DD HH:MM:SS) for Prisma updates. */
function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

async function initializeDatabase() {
  await runMigrations(prisma, { provider: dbProvider, dbPath });
  await verifyPrismaConnection(prisma);
  await refreshTemplateConfigCache();
  if (isSqliteProvider(dbProvider)) {
    console.log('Database ready (SQLite):', dbPath);
  } else {
    console.log('Database ready (PostgreSQL)');
  }
  console.log(`Prisma client ready (${dbProvider})`);
}

const { attachUser, requireAdmin, requirePage, requireAction, requireSelfOrAdmin } =
  createAuthMiddleware(authRepository);

// Whether the shop's business day (by shop-local calendar date, e.g. "2026-07-21") has
// already been closed via Day Close. Used to warn/gate destructive edits (delete) against
// a record's *own* date, not just "today" (matches the FE's useDayClosedStatus intent, but
// enforced server-side and against the record's actual date rather than the current date).
// Honors Settings.enableDayClose — when false, day_closes rows are ignored (UI hides Day Close).
function isDayCloseEnforced() {
  return (cachedTemplateConfig || {}).enableDayClose !== false;
}

async function isBusinessDateClosed(dateKey) {
  if (!dateKey || !isDayCloseEnforced()) return false;
  return !!(await salesRepository.getDayCloseByBusinessDate(dateKey));
}

/** YYYY-MM-DD in a given IANA timezone */
function toDateKeyInTz(dateInput, timeZone = 'Asia/Karachi') {
  return toDateKeyInTzShared(dateInput, timeZone);
}

registerAuthRoutes(app, {
  attachUser,
  requireAdmin,
  requireSelfOrAdmin,
  authRepository,
  prisma,
  writeAudit,
  shopTypeMode,
  refreshTemplateConfigCache,
  getTemplateConfig,
  MAX_USERS,
  MAX_CASHIERS,
});


function getCachedTemplateConfig() {
  return cachedTemplateConfig || {};
}

const { mapInvoice } = registerInvoiceRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  authRepository,
  salesRepository,
  productsRepository,
  stockService,
  customerCredit,
  writeAudit,
  getTemplateConfig,
  getShopTimezone,
  isBusinessDateClosed,
  toDateKeyInTz,
  prisma,
});

registerProductRoutes(app, {
  attachUser,
  requireAction,
  productsRepository,
  stockService,
  stockRepository,
  writeAudit,
  getCachedTemplateConfig,
});

registerSupplierRoutes(app, {
  attachUser,
  requireAction,
  suppliersRepository,
  supplierPayables,
  writeAudit,
  isBusinessDateClosed,
  toDateKeyInTz,
  getShopTimezone,
});

registerPurchaseRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  commercialRepository,
  suppliersRepository,
  supplierPayables,
  productsRepository,
  stockService,
  writeAudit,
  isBusinessDateClosed,
  toDateKeyInTz,
  getShopTimezone,
  getTemplateConfig,
  prisma,
});

registerCustomerRoutes(app, {
  attachUser,
  requireAction,
  customersRepository,
  customerCredit,
  salesRepository,
  writeAudit,
  isBusinessDateClosed,
  toDateKeyInTz,
  getShopTimezone,
});

registerReturnRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  salesRepository,
  stockService,
  writeAudit,
  getShopTimezone,
  isBusinessDateClosed,
  toDateKeyInTz,
  mapInvoice,
});

registerSettingsRoutes(app, {
  attachUser,
  requirePage,
  settingsRepository,
  writeAudit,
  shopTypeMode,
  shopTypeLocked,
  refreshTemplateConfigCache,
  dataDir,
});

registerCreditRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  customerCredit,
  customersRepository,
  salesRepository,
  writeAudit,
  getShopTimezone,
  isBusinessDateClosed,
  toDateKeyInTz,
});

registerDayCloseRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  salesRepository,
  supplierPayables,
  heldBillsRepository,
  writeAudit,
  getShopTimezone,
  isBusinessDateClosed,
  toDateKeyInTz,
  isDayCloseEnforced,
});

registerAbuzarRoutes(app, {
  attachUser,
  requireAdmin,
  requirePage,
  requireAction,
  canPerformAction,
  uuidv4,
  toDateKeyInTz,
  customerCredit,
  suppliersRepository,
  supplierPayables,
  commercialRepository,
  reportingRepository,
  stockRepository,
  salesRepository,
  stockService,
  productsRepository,
  writeAudit,
  getTemplateConfig,
  getShopTimezone,
  refreshTemplateConfigCache,
  mapInvoice,
});

registerHealthRoutes(app, {
  prisma,
  dbProvider,
  APP_VERSION,
  dataDir,
  dbPath,
  shopTypeMode,
});

// Serve frontend (desktop: DIST_PATH from Electron; dev web: ../dist or Vite on :8080)
const distPath = process.env.DIST_PATH || path.join(__dirname, '..', 'dist');
const indexHtml = path.join(distPath, 'index.html');

if (fs.existsSync(indexHtml)) {
  app.use(express.static(distPath));
  // SPA fallback — must not use next() or "Cannot GET /" appears for client routes
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(indexHtml);
  });
  console.log('Serving UI from:', distPath);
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
} else {
  console.error('Desktop mode but dist not found at:', distPath);
}

// Central JSON error handler (routes that call next(err))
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

process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[uncaughtException]', err);
});

// Initialize and start server
try {
  await initializeDatabase();
} catch (err) {
  console.error('Database initialization failed:', err);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
}

const server = app.listen(PORT, HOST, () => {
  console.log(`Server running on http://${HOST}:${PORT}`);
  console.log(`SQLite database: ${dbPath}`);
});

server.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Stop the other process or change PORT.`);
  } else {
    console.error('Server failed to start:', err);
  }
  process.exit(1);
});

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Received ${signal}; closing database connections...`);

  server.close(async () => {
    await prisma.$disconnect().catch((err) => {
      console.error('Prisma disconnect failed:', err);
    });
    process.exit(0);
  });
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
