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
  resolvePermissions,
  sanitizePermissionsPayload,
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
import { createAuthMiddleware, extractSessionToken } from './middleware/auth.js';
import { createLicenseMiddleware } from './middleware/license.js';
import { registerAbuzarRoutes } from './abuzarRoutes.js';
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
  userAuditMeta,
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

// Resolves the caller from the session token without failing the request if absent/invalid.
// Used by routes (like register) that must stay reachable before any admin exists (first-run
// bootstrap) but must otherwise require an authenticated admin.
async function tryGetCallerUser(req) {
  const token = extractSessionToken(req);
  if (!token) return null;
  const session = await authRepository.getSessionById(token);
  if (!session) return null;
  if (!(Date.parse(session.expires_at) > Date.now())) return null;
  return (await authRepository.getUserById(session.user_id)) || null;
}

function formatUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    avatarUrl: row.avatar_url,
    role: row.role,
    createdAt: row.created_at,
    permissions: resolvePermissions(row.role, row.permissions),
  };
}

// Legacy hash function kept only to verify (and migrate) passwords created before scrypt was introduced
function legacyVerify(password) {
  let hash = 0;
  for (let i = 0; i < password.length; i++) {
    const char = password.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(16);
}

const SCRYPT_KEYLEN = 64;

// Hash a password with scrypt, generating a random salt unless one is supplied
function hashPassword(password, salt) {
  const passwordSalt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, passwordSalt, SCRYPT_KEYLEN).toString('hex');
  return { hash, salt: passwordSalt };
}

// Verify a password against a stored scrypt hash + salt using a timing-safe comparison
function verifyPassword(password, storedHash, salt) {
  if (!storedHash || !salt) return false;
  const candidate = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  const stored = Buffer.from(storedHash, 'hex');
  if (candidate.length !== stored.length) return false;
  return crypto.timingSafeEqual(candidate, stored);
}

/** Session lifetime for offline shop PCs (days). */
const SESSION_TTL_DAYS = 14;

async function purgeExpiredSessions() {
  try {
    await authRepository.deleteExpiredSessions(new Date().toISOString());
  } catch {
    /* table may not exist yet during early boot */
  }
}

async function createSession(userId) {
  await purgeExpiredSessions();
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const row = await authRepository.createSession({
    id: token,
    user_id: userId,
    expires_at: expiresAt,
  });
  return { token, expiresAt, createdAt: row.created_at || new Date().toISOString() };
}

function revokeUserSessions(userId, exceptToken = null) {
  return authRepository.revokeUserSessions(userId, exceptToken);
}

// ===================== AUTH ROUTES =====================

// Check if admin exists
app.get('/api/auth/admin-exists', async (req, res) => {
  try {
    const count = await authRepository.countUsers('admin');
    res.json({
      adminExists: count > 0,
      shopTypeMode,
      shopTypeLocked: true,
      shopType: shopTypeMode,
      productName: getEditionProductName(shopTypeMode),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    const user = await authRepository.findUserByEmailInsensitive(email);
    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    if (user.password_salt) {
      // Already migrated: verify with scrypt
      if (!verifyPassword(password, user.password_hash, user.password_salt)) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }
    } else {
      // Legacy account: verify with the old simple hash, then upgrade to scrypt+salt
      if (legacyVerify(password) !== user.password_hash) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }
      const { hash, salt } = hashPassword(password);
      await authRepository.updateUser(user.id, {
        password_hash: hash,
        password_salt: salt,
      });
      user.password_hash = hash;
      user.password_salt = salt;
    }

    const session = await createSession(user.id);
    await writeAudit({ user }, {
      action: 'login',
      entity: 'session',
      entityId: user.id,
      summary: `Login ${user.email}`,
      meta: userAuditMeta(user),
    });
    res.json({
      user: formatUser(user),
      token: session.token,
      expiresAt: session.expiresAt,
      loginAt: session.createdAt,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function normalizeRole(role) {
  if (role === 'admin') return 'admin';
  return 'cashier';
}

// Create user (register)
app.post('/api/auth/register', async (req, res) => {
  try {
    const { email, password, fullName, role: rawRole = 'cashier' } = req.body;
    const role = normalizeRole(rawRole);

    const userCount = await authRepository.countUsers();
    if (userCount >= MAX_USERS) {
      return res.status(400).json({
        error: `Maximum ${MAX_USERS} users allowed (1 admin + ${MAX_CASHIERS} cashiers)`,
      });
    }

    // Once any account exists, this is no longer the first-run bootstrap — only an
    // authenticated admin may create further accounts (cashiers or otherwise).
    if (userCount > 0) {
      const caller = await tryGetCallerUser(req);
      if (!caller || caller.role !== 'admin') {
        return res.status(403).json({ error: 'Admin access required to create accounts' });
      }
    }

    if (role === 'admin') {
      const adminCount = await authRepository.countUsers('admin');
      if (adminCount > 0) {
        return res.status(400).json({ error: 'Admin account already exists' });
      }
    }

    if (role === 'cashier') {
      const adminExists = await authRepository.countUsers('admin');
      if (adminExists === 0) {
        return res.status(400).json({ error: 'Create admin account first' });
      }
      const cashierCount = await authRepository.countUsers('cashier');
      if (cashierCount >= MAX_CASHIERS) {
        return res.status(400).json({
          error: `Maximum ${MAX_CASHIERS} cashier accounts allowed`,
        });
      }
    }

    const existingUser = await authRepository.findUserByEmailInsensitive(email);
    if (existingUser) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    const name = String(fullName || '').trim();
    const mail = String(email || '').trim();
    if (!mail || !name) {
      return res.status(400).json({ error: 'Name, email and password are required' });
    }
    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    const id = uuidv4();
    const { hash: passwordHash, salt: passwordSalt } = hashPassword(password);

    const created = await authRepository.createUser({
      id,
      email: mail,
      password_hash: passwordHash,
      password_salt: passwordSalt,
      full_name: name,
      role,
    });
    // Only issue a session when bootstrapping the first account (caller signs in as that user).
    // Admin-created cashiers must not get an unused live session token.
    const isBootstrap = userCount === 0;
    await writeAudit({ user: created }, {
      action: 'create',
      entity: 'user',
      entityId: id,
      summary: `Created user ${mail} (${role})`,
      meta: userAuditMeta(created),
    });
    if (isBootstrap) {
      const session = await createSession(id);
      return res.status(201).json({
        user: formatUser(created),
        token: session.token,
        expiresAt: session.expiresAt,
        loginAt: session.createdAt,
      });
    }
    res.status(201).json({
      user: formatUser(created),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * First-run setup: create admin + shop profile.
 * Only when no admin exists yet.
 */
app.post('/api/auth/setup', async (req, res) => {
  try {
    const adminCount = await authRepository.countUsers('admin');
    if (adminCount > 0) {
      return res.status(400).json({ error: 'Setup already completed. Sign in instead.' });
    }

    const {
      email,
      password,
      fullName,
      companyName,
      phone = '',
      address = '',
      shopEmail = '',
      currencySymbol = 'Rs',
      timezone = 'Asia/Karachi',
      shopType = DEFAULT_SHOP_TYPE,
    } = req.body || {};

    const mail = String(email || '').trim();
    const name = String(fullName || '').trim();
    if (!mail || !password || !name) {
      return res.status(400).json({ error: 'Name, email and password are required' });
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) {
      return res.status(400).json({ error: 'Admin email is not valid' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    const shopName = String(companyName || '').trim().slice(0, 48);
    if (!shopName) {
      return res.status(400).json({ error: 'Shop name is required' });
    }
    const shopContactEmail = String(shopEmail || '').trim().slice(0, 60);
    if (shopContactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(shopContactEmail)) {
      return res.status(400).json({ error: 'Shop email is not valid' });
    }
    const shopPhone = String(phone || '').trim().slice(0, 24);
    const shopAddress = String(address || '').trim().slice(0, 120);

    const existingUser = await authRepository.findUserByEmailInsensitive(mail);
    if (existingUser) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    // Build-locked editions ignore client shopType (prevents tampering / wrong edition).
    const type = resolveSetupShopType(shopTypeMode, shopType);

    const id = uuidv4();
    const { hash: passwordHash, salt: passwordSalt } = hashPassword(password);

    let created;
    await prisma.$transaction(async (tx) => {
      const txAuthRepository = createAuthRepository(tx);
      const txSettingsRepository = createSettingsRepository(tx);
      created = await txAuthRepository.createUser({
        id,
        email: mail,
        password_hash: passwordHash,
        password_salt: passwordSalt,
        full_name: name,
        role: 'admin',
      });

      const settings = await txSettingsRepository.getInvoiceSettings();
      let templateConfig = {};
      if (settings?.template_config) {
        try {
          templateConfig = JSON.parse(settings.template_config);
        } catch {
          templateConfig = {};
        }
      }
      const typeDefaults = getShopTypeDefaults(type);
      const printSeed = getShopTypePrintSeed(type);
      const seedIdentity = getShopTypeSeedIdentity(type);
      templateConfig = {
        ...templateConfig,
        ...typeDefaults,
        currencySymbol: String(currencySymbol || 'Rs').trim() || 'Rs',
        timezone: String(timezone || 'Asia/Karachi').trim() || 'Asia/Karachi',
        thermal: {
          ...(templateConfig.thermal && typeof templateConfig.thermal === 'object'
            ? templateConfig.thermal
            : {}),
          ...printSeed.thermal,
        },
        a4: {
          ...(templateConfig.a4 && typeof templateConfig.a4 === 'object' ? templateConfig.a4 : {}),
          ...printSeed.a4,
        },
      };
      const templateJson = JSON.stringify(templateConfig);
      const identityPatch = {
        company_name: shopName,
        address: shopAddress,
        phone: shopPhone,
        email: shopContactEmail,
        footer_text: seedIdentity.footerText,
        template_config: templateJson,
      };

      if (settings) {
        await txSettingsRepository.updateInvoiceSettings(settings.id, identityPatch);
      } else {
        await txSettingsRepository.createInvoiceSettings({
          id: uuidv4(),
          ...identityPatch,
        });
      }
    });

    // Setup writes template_config — keep in-memory cache in sync for tax / modules / shop type.
    await refreshTemplateConfigCache();

    const session = await createSession(id);
    await writeAudit({ user: created }, {
      action: 'create',
      entity: 'user',
      entityId: id,
      summary: `First-run setup: admin ${mail} (${type})`,
      meta: { ...userAuditMeta(created), shopType: type },
    });

    res.status(201).json({
      user: formatUser(created),
      token: session.token,
      expiresAt: session.expiresAt,
      loginAt: session.createdAt,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Current session user
app.get('/api/auth/me', attachUser, (req, res) => {
  try {
    res.json({
      user: formatUser(req.user),
      loginAt: req.session?.created_at || null,
      expiresAt: req.session?.expires_at || null,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Logout — revoke current session token
app.post('/api/auth/logout', attachUser, async (req, res) => {
  try {
    if (req.sessionToken) {
      await authRepository.deleteSession(req.sessionToken);
    }
    res.json({ message: 'Logged out' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update password
app.put('/api/auth/password/:userId', attachUser, requireSelfOrAdmin('userId'), async (req, res) => {
  try {
    const { userId } = req.params;
    const { currentPassword, newPassword } = req.body;

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    const user = await authRepository.getUserById(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const isSelfChange = req.user.id === userId;
    if (isSelfChange) {
      // A user changing their own password must prove they know the current one.
      // (An admin resetting another user's password is exempt — that's the recovery flow.)
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required' });
      }
      const isValid = user.password_salt
        ? verifyPassword(currentPassword, user.password_hash, user.password_salt)
        : legacyVerify(currentPassword) === user.password_hash;
      if (!isValid) {
        return res.status(403).json({ error: 'Current password is incorrect' });
      }
    } else if (currentPassword) {
      const isValid = user.password_salt
        ? verifyPassword(currentPassword, user.password_hash, user.password_salt)
        : legacyVerify(currentPassword) === user.password_hash;
      if (!isValid) {
        return res.status(403).json({ error: 'Current password is incorrect' });
      }
    }

    const { hash: passwordHash, salt: passwordSalt } = hashPassword(newPassword);
    await authRepository.updateUser(userId, {
      password_hash: passwordHash,
      password_salt: passwordSalt,
    });

    // Drop other devices' sessions; keep this request's session valid
    await revokeUserSessions(userId, req.sessionToken || null);

    await writeAudit(req, {
      action: 'update',
      entity: 'user',
      entityId: userId,
      summary: `Password changed for ${user.email}`,
      meta: { email: user.email, fullName: user.full_name },
    });
    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== USER ROUTES =====================

// Get all users
app.get('/api/users', attachUser, requireAdmin, async (req, res) => {
  try {
    const users = await authRepository.listUsers();
    res.json(users.map(formatUser));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get user by ID
app.get('/api/users/:id', attachUser, requireSelfOrAdmin(), async (req, res) => {
  try {
    const user = await authRepository.getUserById(req.params.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(formatUser(user));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update user
app.put('/api/users/:id', attachUser, requireSelfOrAdmin(), async (req, res) => {
  try {
    const { id } = req.params;
    const { fullName, avatarUrl, role: rawRole } = req.body;
    const existingUser = await authRepository.getUserById(id);
    if (!existingUser) {
      return res.status(404).json({ error: 'User not found' });
    }

    const updateData = {};
    if (fullName !== undefined) {
      const name = String(fullName || '').trim();
      if (!name) {
        return res.status(400).json({ error: 'Full name is required' });
      }
      updateData.full_name = name;
    }
    if (avatarUrl !== undefined) {
      updateData.avatar_url = avatarUrl;
    }
    if (rawRole !== undefined) {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Only admin can change roles' });
      }
      const role = normalizeRole(rawRole);
      if (role === 'admin') {
        const adminCount = await authRepository.countUsers('admin');
        if (existingUser.role !== 'admin' && adminCount > 0) {
          return res.status(400).json({ error: 'Admin account already exists' });
        }
      } else if (role === 'cashier') {
        if (existingUser.role === 'admin') {
          const adminCount = await authRepository.countUsers('admin');
          if (adminCount <= 1) {
            return res.status(400).json({ error: 'Cannot demote the last admin' });
          }
        }
      }
      updateData.role = role;
    }

    const user =
      Object.keys(updateData).length > 0
        ? await authRepository.updateUser(id, updateData)
        : existingUser;
    const changes = collectChanges(
      {
        fullName: existingUser.full_name,
        avatarUrl: existingUser.avatar_url,
        role: existingUser.role,
      },
      {
        fullName: user.full_name,
        avatarUrl: user.avatar_url,
        role: user.role,
      }
    );
    await writeAudit(req, {
      action: 'update',
      entity: 'user',
      entityId: id,
      summary: `Updated user ${user.email}${changesSummarySuffix(changes)}`,
      meta: withChangesMeta(undefined, changes),
    });
    res.json(formatUser(user));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update cashier permissions (admin only)
app.put('/api/users/:id/permissions', attachUser, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { pages, actions } = req.body;

    const user = await authRepository.getUserById(id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (user.role === 'admin') {
      return res.status(400).json({ error: 'Admin always has full access' });
    }

    const sanitized = sanitizePermissionsPayload(pages, actions);
    let prevPerms = { pages: [], actions: [] };
    try {
      prevPerms = user.permissions ? JSON.parse(user.permissions) : prevPerms;
    } catch {
      /* keep empty */
    }
    const updated = await authRepository.updateUser(id, {
      permissions: JSON.stringify(sanitized),
    });
    // Force re-login so cashier FE picks up new ACLs (stale localStorage otherwise).
    await revokeUserSessions(id);

    const changes = collectChanges(
      { pages: prevPerms.pages || [], actions: prevPerms.actions || [] },
      { pages: sanitized.pages || [], actions: sanitized.actions || [] }
    );
    await writeAudit(req, {
      action: 'update',
      entity: 'user',
      entityId: id,
      summary: `Updated permissions for ${updated.email}${changesSummarySuffix(changes)}`,
      meta: withChangesMeta(undefined, changes),
    });
    res.json(formatUser(updated));
  } catch (error) {
    const status = error?.statusCode === 400 ? 400 : 500;
    res.status(status).json({ error: error.message });
  }
});

// Delete user
app.delete('/api/users/:id', attachUser, requireAdmin, async (req, res) => {
  try {
    const existing = await authRepository.getUserById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'User not found' });
    if (req.params.id === req.user.id) {
      return res.status(400).json({ error: 'You cannot delete your own account' });
    }
    await revokeUserSessions(req.params.id);
    await authRepository.deleteUser(req.params.id);
    await writeAudit(req, {
      action: 'delete',
      entity: 'user',
      entityId: req.params.id,
      summary: `Deleted user ${existing.email}`,
      meta: userAuditMeta(existing),
    });
    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== PRODUCT ROUTES =====================

function mapProduct(p) {
  return {
    id: p.id,
    name: p.name,
    sku: p.sku,
    barcode: p.barcode || '',
    barcodeAlt: p.barcode_alt || '',
    unit: p.unit || 'Pcs',
    company: p.company || '',
    genericName: p.generic_name || '',
    packSize: p.pack_size || '',
    unitsPerPack: Number(p.units_per_pack) || 0,
    looseQty: Number(p.loose_qty) || 0,
    costPrice: p.cost_price,
    sellingPrice: p.selling_price,
    wholesalePrice: p.wholesale_price ?? 0,
    stock: p.stock,
    reorderLevel: p.reorder_level ?? 5,
    maxStock: p.max_stock ?? 0,
    category: p.category,
    location: p.location || '',
    description: p.description,
    batchNo: p.batch_no || '',
    expiryDate: p.expiry_date || null,
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  };
}

// Distinct product categories (must be before /products/:id)
app.get('/api/products/categories', attachUser, async (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    res.json(await productsRepository.listDistinctCategories());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Distinct manufacturers / companies (must be before /products/:id)
app.get('/api/products/companies', attachUser, async (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    res.json(await productsRepository.listDistinctCompanies());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get products — optional q / category / limit / offset (paged response when limit set)
app.get('/api/products', attachUser, async (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const q = String(req.query.q || '').trim();
    const category = String(req.query.category || '').trim();
    const limitRaw = parseInt(String(req.query.limit || ''), 10);
    const offsetRaw = parseInt(String(req.query.offset || ''), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
    const paged = limit > 0 || String(req.query.paged || '') === '1';

    if (!paged) {
      const products = await productsRepository.list({ q, category });
      return res.json(products.map((p) => stripProduct(mapProduct(p), req.perms)));
    }

    const pageLimit = limit || 100;
    const [total, products] = await Promise.all([
      productsRepository.count({ q, category }),
      productsRepository.list({ q, category, limit: pageLimit, offset }),
    ]);
    res.json({
      items: products.map((p) => stripProduct(mapProduct(p), req.perms)),
      total,
      limit: pageLimit,
      offset,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get product by ID
app.get('/api/products/:id', attachUser, async (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const product = await productsRepository.getById(req.params.id);
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }
    res.json(stripProduct(mapProduct(product), req.perms));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create product
app.post('/api/products', attachUser, requireAction('products.create'), async (req, res) => {
  try {
    const {
      name,
      sku,
      barcode,
      barcodeAlt,
      unit,
      company,
      genericName,
      packSize,
      unitsPerPack,
      looseQty,
      costPrice,
      sellingPrice,
      wholesalePrice,
      stock,
      reorderLevel,
      maxStock,
      category,
      location,
      description,
      batchNo,
      expiryDate,
    } = req.body;

    const nameVal = String(name || '').trim();
    const skuVal = String(sku || '').trim().toUpperCase();
    if (!nameVal || !skuVal) {
      return res.status(400).json({ error: 'Item name and item code are required' });
    }

    const looseQtyVal = Math.max(0, Number(looseQty) || 0);
    const unitsPerPackVal = Math.floor(Number(unitsPerPack) || 0);
    const stockVal = Math.max(0, Math.floor(Number(stock) || 0));
    const canSetCost =
      req.user.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
    const costVal = canSetCost ? Number(costPrice) || 0 : 0;
    const sellVal = Number(sellingPrice) || 0;
    const wholeVal = canSetCost ? Number(wholesalePrice) || 0 : 0;
    if (costVal < 0 || sellVal < 0 || wholeVal < 0) {
      return res.status(400).json({ error: 'Prices cannot be negative' });
    }

    const unitVal = unit || 'Pcs';
    const unitLower = String(unitVal).toLowerCase();
    const stripLike = unitLower === 'strip' || unitLower === 'tablet' || unitLower === 'loose';
    if (stripLike && unitsPerPackVal < 2) {
      return res.status(400).json({
        error: 'Tablets per strip is required for Strip / Tablet items (e.g. 10).',
      });
    }

    if (unitsPerPackVal > 1 && looseQtyVal >= unitsPerPackVal) {
      return res.status(400).json({
        error: `Loose tablets must be less than ${unitsPerPackVal} (tablets per strip).`,
      });
    }

    const batchMode = await stockService.isBatchInventoryEnabled();
    const batchNoVal = String(batchNo || '').trim();
    if (batchMode && (stockVal > 0 || looseQtyVal > 0) && !expiryDate) {
      return res.status(400).json({
        error: 'Expiry date is required when batch tracking is on and opening stock is entered.',
      });
    }
    if (batchMode && (stockVal > 0 || looseQtyVal > 0) && !batchNoVal) {
      return res.status(400).json({
        error: 'Batch number is required when batch tracking is on and opening stock is entered.',
      });
    }

    if (await productsRepository.getBySku(skuVal)) {
      return res.status(400).json({ error: 'Item code already exists' });
    }

    const barcodeVal = barcode || '';
    const barcodeAltVal = barcodeAlt || '';
    if (barcodeVal) {
      const clash = await productsRepository.findBarcodeClash(barcodeVal);
      if (clash) {
        return res.status(400).json({ error: `Barcode already used by ${clash.sku}` });
      }
    }
    if (barcodeAltVal) {
      const clash = await productsRepository.findBarcodeClash(barcodeAltVal);
      if (clash) {
        return res.status(400).json({ error: `Alternate barcode already used by ${clash.sku}` });
      }
    }

    const id = uuidv4();
    const packSizeVal =
      packSize || (unitsPerPackVal > 1 ? `${unitsPerPackVal}'s` : '');
    const defaultReorderLevel = getDefaultReorderLevel(cachedTemplateConfig || {});

    const product = await stockService.transaction(async (ops) => {
      const tx = ops.client;
      const txProductsRepository = createProductsRepository(tx);

      await txProductsRepository.create({
        id,
        name: nameVal,
        sku: skuVal,
        barcode: barcodeVal,
        barcode_alt: barcodeAltVal,
        unit: unitVal,
        company: company || '',
        generic_name: genericName || '',
        pack_size: packSizeVal,
        units_per_pack: unitsPerPackVal > 1 ? unitsPerPackVal : 0,
        loose_qty: looseQtyVal,
        cost_price: costVal,
        selling_price: sellVal,
        wholesale_price: wholeVal,
        stock: stockVal,
        reorder_level: reorderLevel ?? defaultReorderLevel,
        max_stock: maxStock ?? 0,
        category: category || '',
        location: String(location || '').trim(),
        description: description || null,
        batch_no: batchNoVal,
        expiry_date: expiryDate || null,
      });

      if (batchMode && (stockVal > 0 || looseQtyVal > 0)) {
        await ops.addBatchStock({
          productId: id,
          batchNo: batchNoVal,
          expiryDate: expiryDate || null,
          quantity: stockVal,
          looseQty: looseQtyVal,
          costPrice: costVal,
        });
      }

      // Ledger opening movement so stock-ledger opening ≠ blank for master stock-in.
      if (stockVal > 0 || looseQtyVal > 0) {
        const adjId = uuidv4();
        const adjNo = await nextPrefixed(tx, 'stock_adjustments', 'adjustment_number', 'ADJ');
        await tx.stock_adjustments.create({
          data: {
            id: adjId,
            adjustment_number: adjNo,
            product_id: id,
            product_name: nameVal,
            quantity_delta: stockVal,
            loose_qty_delta: unitsPerPackVal > 1 ? looseQtyVal : 0,
            reason: 'opening',
            notes: 'Opening stock from Item Master',
          },
        });
      }

      const row = await tx.products.findUnique({ where: { id } });
      const pack = resolveUnitsPerPack(row);
      if (pack > 0) {
        return tx.products.update({ where: { id }, data: { units_per_pack: pack } });
      }
      return row;
    });

    await writeAudit(req, {
      action: 'create',
      entity: 'product',
      entityId: id,
      summary: `Created product ${nameVal} (${skuVal})`,
      meta: productAuditMeta(product),
    });

    res.status(201).json(stripProduct(mapProduct(product), req.perms));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update product (partial-safe: missing fields keep existing values)
app.put('/api/products/:id', attachUser, requireAction('products.edit'), async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await productsRepository.getById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Item not found' });
    }

    const pick = (key, column = key) =>
      req.body[key] !== undefined ? req.body[key] : existing[column];

    const canSetCost = canPerformAction(req.perms, 'view.costPrice');
    const defaultReorderLevel = getDefaultReorderLevel(cachedTemplateConfig || {});

    const product = await stockService.transaction(async (ops) => {
      const tx = ops.client;
      const txProductsRepository = createProductsRepository(tx);

      const batchMode = await ops.isBatchInventoryEnabled();
      if (batchMode) await ops.pruneEmptyBatches(id);
      const hasBatches = batchMode && (await ops.getProductBatches(id, { inStockOnly: true })).length > 0;

      const name = pick('name');
      const skuRaw = pick('sku');
      const sku = skuRaw != null ? String(skuRaw).trim().toUpperCase() : existing.sku;
      const barcode = pick('barcode');
      const barcodeAlt = pick('barcodeAlt', 'barcode_alt');
      const unit = pick('unit');
      const company = pick('company');
      const genericName = pick('genericName', 'generic_name');
      const packSize = pick('packSize', 'pack_size');
      let unitsPerPackPick =
        req.body.unitsPerPack !== undefined
          ? Math.floor(Number(req.body.unitsPerPack) || 0)
          : Number(existing.units_per_pack) || 0;
      const onHandStock =
        (Number(existing.stock) || 0) > 0 || (Number(existing.loose_qty) || 0) > 0;
      if (hasBatches || onHandStock) {
        unitsPerPackPick = Number(existing.units_per_pack) || 0;
        if (
          req.body.unitsPerPack !== undefined &&
          Math.floor(Number(req.body.unitsPerPack) || 0) !== unitsPerPackPick &&
          Math.floor(Number(req.body.unitsPerPack) || 0) > 1
        ) {
          throw new Error(
            hasBatches
              ? 'Cannot change tablets per strip while batch stock exists. Use Stock Adjust.'
              : 'Cannot change tablets per strip while stock is on hand. Adjust stock to zero first.'
          );
        }
        if (req.body.unit !== undefined && String(req.body.unit) !== String(existing.unit)) {
          throw new Error(
            hasBatches
              ? 'Cannot change unit while batch stock exists.'
              : 'Cannot change unit while stock is on hand.'
          );
        }
      }
      const costPrice = canSetCost ? pick('costPrice', 'cost_price') : existing.cost_price;
      const sellingPrice = pick('sellingPrice', 'selling_price');
      const wholesalePrice = canSetCost
        ? pick('wholesalePrice', 'wholesale_price')
        : existing.wholesale_price;
      const reorderLevel = pick('reorderLevel', 'reorder_level');
      const maxStock = pick('maxStock', 'max_stock');
      const category = pick('category');
      const location =
        req.body.location !== undefined
          ? String(req.body.location || '').trim()
          : existing.location || '';
      const description = pick('description');

      /** When batches exist, stock/batch qty is managed via Purchases & Stock Adjust — not item master. */
      const looseQty = hasBatches
        ? existing.loose_qty
        : req.body.looseQty !== undefined
          ? Math.max(0, Number(req.body.looseQty) || 0)
          : existing.loose_qty;
      const stock = hasBatches ? existing.stock : pick('stock');
      const batchNo = hasBatches ? existing.batch_no : pick('batchNo', 'batch_no');
      const expiryDate =
        hasBatches
          ? existing.expiry_date
          : req.body.expiryDate !== undefined
            ? req.body.expiryDate || null
            : existing.expiry_date;

      const prevStock = Number(existing.stock) || 0;
      const prevLoose = Number(existing.loose_qty) || 0;
      const nextStock = Number(stock) || 0;
      const nextLoose = Number(looseQty) || 0;
      const stockDelta = nextStock - prevStock;
      const looseDelta = nextLoose - prevLoose;

      if (sku) {
        const existingSku = await txProductsRepository.getBySku(sku);
        if (existingSku && existingSku.id !== id) {
          throw new Error('Item code already exists');
        }
      }

      const unitLower = String(unit || existing.unit || '').toLowerCase();
      const stripLike = unitLower === 'strip' || unitLower === 'tablet' || unitLower === 'loose';
      if (stripLike && unitsPerPackPick < 2) {
        throw new Error('Tablets per strip is required for Strip / Tablet items (e.g. 10).');
      }

      if (unitsPerPackPick > 1 && looseQty >= unitsPerPackPick) {
        throw new Error(`Loose tablets must be less than ${unitsPerPackPick} (tablets per strip).`);
      }

      if (
        batchMode &&
        !hasBatches &&
        (nextStock > 0 || nextLoose > 0) &&
        isMissingExpiry(expiryDate)
      ) {
        throw new Error('Expiry date is required when batch tracking is on and opening stock is entered.');
      }
      if (
        batchMode &&
        !hasBatches &&
        (nextStock > 0 || nextLoose > 0) &&
        !String(batchNo || '').trim()
      ) {
        throw new Error('Batch number is required when batch tracking is on and opening stock is entered.');
      }

      for (const code of [barcode, barcodeAlt]) {
        const c = String(code || '').trim();
        if (!c) continue;
        const clash = await txProductsRepository.findBarcodeClash(c, id);
        if (clash) {
          throw new Error(`Barcode already used by ${clash.sku}`);
        }
      }

      await txProductsRepository.update(id, {
        name,
        sku,
        barcode: barcode || '',
        barcode_alt: barcodeAlt || '',
        unit: unit || 'Pcs',
        company: company || '',
        generic_name: genericName || '',
        pack_size: packSize || '',
        units_per_pack: unitsPerPackPick > 1 ? unitsPerPackPick : 0,
        loose_qty: looseQty,
        cost_price: costPrice,
        selling_price: sellingPrice,
        wholesale_price: wholesalePrice ?? 0,
        stock,
        reorder_level: reorderLevel ?? existing.reorder_level ?? defaultReorderLevel,
        max_stock: maxStock ?? 0,
        category,
        location,
        description,
        batch_no: batchNo || '',
        expiry_date: expiryDate,
      });

      if (batchMode && !hasBatches) {
        await ops.upsertProductOpeningBatch(id, {
          batchNo: batchNo || '',
          expiryDate,
          quantity: stock,
          looseQty,
          costPrice,
        });
      } else if (batchMode && hasBatches) {
        await ops.syncProductFromBatches(id);
      }

      // Ledger movement when master stock/loose changes (non-batch path, or first opening batch).
      if (!hasBatches && (stockDelta !== 0 || looseDelta !== 0)) {
        const adjId = uuidv4();
        const adjNo = await ops.nextAdjustmentNumber();
        const reason =
          prevStock === 0 && prevLoose === 0 && (stockDelta > 0 || looseDelta > 0)
            ? 'opening'
            : 'adjustment';
        await tx.stock_adjustments.create({
          data: {
            id: adjId,
            adjustment_number: adjNo,
            product_id: id,
            product_name: name,
            quantity_delta: stockDelta,
            loose_qty_delta: unitsPerPackPick > 1 ? looseDelta : 0,
            reason,
            notes: reason === 'opening' ? 'Opening stock from Item Master' : 'Stock change from Item Master',
          },
        });
      }

      const row = await tx.products.findUnique({ where: { id } });
      const pack = resolveUnitsPerPack(row);
      if (pack > 0) {
        return tx.products.update({ where: { id }, data: { units_per_pack: pack } });
      }
      return row;
    });

    const productChanges = collectChanges(
      {
        name: existing.name,
        sku: existing.sku,
        barcode: existing.barcode,
        barcodeAlt: existing.barcode_alt,
        unit: existing.unit,
        company: existing.company,
        genericName: existing.generic_name,
        packSize: existing.pack_size,
        unitsPerPack: existing.units_per_pack,
        looseQty: existing.loose_qty,
        costPrice: existing.cost_price,
        sellingPrice: existing.selling_price,
        wholesalePrice: existing.wholesale_price,
        stock: existing.stock,
        reorderLevel: existing.reorder_level,
        maxStock: existing.max_stock,
        category: existing.category,
        location: existing.location,
        description: existing.description,
        batchNo: existing.batch_no,
        expiryDate: existing.expiry_date,
      },
      {
        name: product.name,
        sku: product.sku,
        barcode: product.barcode,
        barcodeAlt: product.barcode_alt,
        unit: product.unit,
        company: product.company,
        genericName: product.generic_name,
        packSize: product.pack_size,
        unitsPerPack: product.units_per_pack,
        looseQty: product.loose_qty,
        costPrice: product.cost_price,
        sellingPrice: product.selling_price,
        wholesalePrice: product.wholesale_price,
        stock: product.stock,
        reorderLevel: product.reorder_level,
        maxStock: product.max_stock,
        category: product.category,
        location: product.location,
        description: product.description,
        batchNo: product.batch_no,
        expiryDate: product.expiry_date,
      }
    );
    await writeAudit(req, {
      action: 'update',
      entity: 'product',
      entityId: id,
      summary: `Updated product ${product.name} (${product.sku})${changesSummarySuffix(productChanges)}`,
      meta: withChangesMeta(undefined, productChanges),
    });
    res.json(stripProduct(mapProduct(product), req.perms));
  } catch (error) {
    const status =
      /already exists|required|Cannot change|must be less than|Barcode already used|Loose tablets must be/i.test(
        error.message
      )
        ? 400
        : 500;
    res.status(status).json({ error: error.message });
  }
});

// Product batches (multi-batch inventory)
app.get('/api/products/:id/batches', attachUser, async (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const product = await productsRepository.getById(req.params.id);
    if (!product) return res.status(404).json({ error: 'Item not found' });
    await stockRepository.pruneEmptyBatches(req.params.id);
    const batches = await stockRepository.listBatches(req.params.id);
    res.json(batches.map((batch) => stripBatch(batch, req.perms)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Bulk import products from CSV (medicine master)
app.post('/api/products/import', attachUser, async (req, res) => {
  try {
    const csv = String(req.body?.csv || '');
    if (!csv.trim()) {
      return res.status(400).json({ error: 'CSV content is required' });
    }
    const mode = req.body?.mode === 'create' ? 'create' : 'upsert';
    const isAdmin = req.user?.role === 'admin';
    const canCreate = isAdmin || canPerformAction(req.perms, 'products.create');
    const canEdit = isAdmin || canPerformAction(req.perms, 'products.edit');
    if (mode === 'create' && !canCreate) {
      return res.status(403).json({ error: 'Access denied' });
    }
    // Upsert updates existing rows — require edit; new rows in upsert still need create
    if (mode === 'upsert' && (!canCreate || !canEdit)) {
      return res.status(403).json({
        error: canCreate
          ? 'products.edit required for upsert import'
          : 'Access denied',
      });
    }
    const defaultReorder = getDefaultReorderLevel(cachedTemplateConfig || {});
    const result = await importProductsCsv(stockService, csv, {
      mode,
      uuidv4,
      canViewCost: canPerformAction(req.perms, 'view.costPrice'),
      defaultReorder,
    });
    if (result.created + result.updated > 0) {
      await writeAudit(req, {
        action: 'import',
        entity: 'product',
        entityId: null,
        summary: `Imported products: ${result.created} created, ${result.updated} updated`,
        meta: { created: result.created, updated: result.updated, skipped: result.skipped },
      });
    }
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete product
app.delete('/api/products/:id', attachUser, requireAction('products.delete'), async (req, res) => {
  try {
    const existing = await productsRepository.getById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Item not found' });
    }
    const id = req.params.id;
    const refs = await productsRepository.countJsonItemRefs(id);
    const stock = Number(existing.stock) || 0;
    const loose = Number(existing.loose_qty) || 0;
    if (stock > 0 || loose > 0) {
      return res.status(400).json({
        error: `Cannot delete: stock on hand (${stock}${loose ? ` + ${loose}t` : ''}). Adjust to zero first.`,
      });
    }
    const blockers = Object.entries(refs)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${k}=${n}`);
    if (blockers.length) {
      return res.status(400).json({
        error: `Cannot delete: item used in history (${blockers.join(', ')})`,
      });
    }
    await productsRepository.deleteBatches(id);
    await productsRepository.deleteStockAdjustments(id);
    await productsRepository.delete(id);
    await writeAudit(req, {
      action: 'delete',
      entity: 'product',
      entityId: id,
      summary: existing
        ? `Deleted product ${existing.name} (${existing.sku})`
        : `Deleted product ${id}`,
      meta: productAuditMeta(existing),
    });
    res.json({ message: 'Product deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== SUPPLIER ROUTES =====================

function mapSupplier(s, extra = {}) {
  return {
    id: s.id,
    name: s.name,
    phone: s.phone || '',
    email: s.email || undefined,
    address: s.address || undefined,
    company: s.company || '',
    notes: s.notes || undefined,
    openingBalance: Number(s.opening_balance) || 0,
    createdAt: s.created_at,
    updatedAt: s.updated_at,
    ...extra,
  };
}

app.get('/api/suppliers', attachUser, async (req, res) => {
  try {
    if (!canReadSuppliers(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const q = String(req.query.q || '').trim();
    const limitRaw = parseInt(String(req.query.limit || ''), 10);
    const offsetRaw = parseInt(String(req.query.offset || ''), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(5000, Math.max(1, limitRaw)) : 0;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
    const paged = limit > 0 || String(req.query.paged || '') === '1';
    const withStats = paged || String(req.query.stats || '') === '1';

    const purchaseAgg = await suppliersRepository.purchaseAggBySupplier();
    const aggMap = new Map(purchaseAgg.map((r) => [r.sid, r]));

    const mapWithStats = async (s) => {
      const st = aggMap.get(s.id);
      return mapSupplier(s, {
        due: await supplierPayables.supplierPayableBalance(s.id),
        bills: Number(st?.bills) || 0,
        purchaseAmount: Number(st?.amount) || 0,
        lastPurchaseAt: st?.lastAt || undefined,
        openingLocked: await supplierPayables.supplierHasLedgerActivity(s.id),
      });
    };

    if (!paged) {
      const rows = await suppliersRepository.list({ q });
      return res.json(await Promise.all(rows.map(mapWithStats)));
    }

    const pageLimit = limit || 100;
    const [total, rows] = await Promise.all([
      suppliersRepository.count({ q }),
      suppliersRepository.list({ q, limit: pageLimit, offset }),
    ]);
    const items = withStats
      ? await Promise.all(rows.map(mapWithStats))
      : rows.map((s) => mapSupplier(s));
    res.json({
      items,
      total,
      limit: pageLimit,
      offset,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/suppliers', attachUser, requireAction('suppliers.create'), async (req, res) => {
  try {
    const { name, phone, email, address, company, notes, openingBalance } = req.body;
    if (!name?.trim() || !phone?.trim()) {
      return res.status(400).json({ error: 'Supplier name and phone are required' });
    }
    const phoneTrim = phone.trim();
    const nameTrim = name.trim();
    if (await suppliersRepository.phoneTaken(phoneTrim)) {
      return res.status(400).json({ error: 'A supplier with this phone already exists' });
    }
    const dupName = await suppliersRepository.findByNameInsensitive(nameTrim);
    if (dupName) {
      return res.status(400).json({ error: 'A supplier with this name already exists' });
    }
    const opening = Math.max(0, Number(openingBalance) || 0);
    if (opening > 0 && req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Only admin can set supplier opening balance' });
    }
    const id = uuidv4();
    const created = await suppliersRepository.create({
      id,
      name: nameTrim,
      phone: phoneTrim,
      email: email?.trim() || null,
      address: address?.trim() || null,
      company: company?.trim() || '',
      notes: notes?.trim() || null,
      opening_balance: opening,
    });
    await writeAudit(req, {
      action: 'create',
      entity: 'supplier',
      entityId: id,
      summary: `Supplier created: ${nameTrim}`,
      meta: partyAuditMeta(created, 'supplier'),
    });

    res.status(201).json(mapSupplier(created));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/suppliers/:id', attachUser, requireAction('suppliers.edit'), async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await suppliersRepository.getById(id);
    if (!existing) return res.status(404).json({ error: 'Supplier not found' });

    const nameRaw = req.body.name !== undefined ? req.body.name : existing.name;
    const phoneRaw = req.body.phone !== undefined ? req.body.phone : existing.phone;
    const name = typeof nameRaw === 'string' ? nameRaw.trim() : '';
    const phone = typeof phoneRaw === 'string' ? phoneRaw.trim() : '';
    if (!name || !phone) {
      return res.status(400).json({ error: 'Supplier name and phone are required' });
    }

    if (await suppliersRepository.phoneTaken(phone, id)) {
      return res.status(400).json({ error: 'A supplier with this phone already exists' });
    }
    const dupName = await suppliersRepository.findByNameInsensitive(name, id);
    if (dupName) {
      return res.status(400).json({ error: 'A supplier with this name already exists' });
    }

    const email =
      req.body.email !== undefined
        ? req.body.email?.trim() || null
        : existing.email;
    const address =
      req.body.address !== undefined
        ? req.body.address?.trim() || null
        : existing.address;
    const company =
      req.body.company !== undefined
        ? req.body.company?.trim() || ''
        : existing.company;
    const notes =
      req.body.notes !== undefined ? req.body.notes?.trim() || null : existing.notes;
    const prevOpening = Number(existing.opening_balance) || 0;
    let opening = prevOpening;
    if (req.body.openingBalance !== undefined) {
      const nextOpening = Math.max(0, Number(req.body.openingBalance) || 0);
      if (Math.abs(nextOpening - prevOpening) > 0.001 && req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Only admin can change supplier opening balance' });
      }
      if (
        Math.abs(nextOpening - prevOpening) > 0.001 &&
        (await supplierPayables.supplierHasLedgerActivity(id))
      ) {
        return res.status(400).json({
          error:
            'Opening balance is locked after purchases, returns, or payments. Use a supplier payment / return instead.',
        });
      }
      opening = nextOpening;
    }

    const updated = await suppliersRepository.update(id, {
      name,
      phone,
      email,
      address,
      company: company || '',
      notes,
      opening_balance: opening,
    });
    if (name !== existing.name) {
      await suppliersRepository.syncRelatedSupplierNames(id, name);
    }

    const supplierChanges = collectChanges(
      {
        name: existing.name,
        phone: existing.phone,
        email: existing.email,
        address: existing.address,
        company: existing.company,
        notes: existing.notes,
        openingBalance: existing.opening_balance,
      },
      {
        name,
        phone,
        email,
        address,
        company: company || '',
        notes,
        openingBalance: opening,
      }
    );
    await writeAudit(req, {
      action: 'update',
      entity: 'supplier',
      entityId: id,
      summary: `Supplier updated: ${name}${changesSummarySuffix(supplierChanges)}`,
      meta: withChangesMeta(undefined, supplierChanges),
    });
    res.json(mapSupplier(updated));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/suppliers/:id', attachUser, requireAction('suppliers.delete'), async (req, res) => {
  try {
    const existing = await suppliersRepository.getById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Supplier not found' });

    const { purchaseCount, returnCount, paymentCount } =
      await suppliersRepository.deleteBlockers(req.params.id);
    const due = await supplierPayables.supplierPayableBalance(req.params.id);
    if (purchaseCount > 0 || returnCount > 0 || paymentCount > 0 || Math.abs(due) > 0.001) {
      return res.status(400).json({
        error: `Cannot delete supplier with history (purchases ${purchaseCount}, returns ${returnCount}, payments ${paymentCount}, due ${due}). Clear payables first or keep the master for records.`,
      });
    }

    await suppliersRepository.delete(req.params.id);
    await writeAudit(req, {
      action: 'delete',
      entity: 'supplier',
      entityId: req.params.id,
      summary: `Supplier deleted: ${existing.name}`,
      meta: partyAuditMeta(existing, 'supplier'),
    });
    res.json({ message: 'Supplier deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== PURCHASE ROUTES =====================

async function mapPurchaseAsync(row, perms) {
  const paidAmount = row.paid_amount ?? 0;
  const total = row.total || 0;
  const returnCredit = Number(await commercialRepository.purchaseReturnCredit(row.id)) || 0;
  const status = purchasePayStatus(paidAmount, total, returnCredit);
  const netDue = Math.max(0, Math.round((total - paidAmount - returnCredit) * 100) / 100);
  let items = JSON.parse(row.items || '[]');
  if (perms && !canPerformAction(perms, 'view.costPrice')) {
    items = items.map((it) => {
      if (!it || typeof it !== 'object') return it;
      const out = { ...it };
      delete out.tradePrice;
      delete out.total;
      return out;
    });
  }
  return {
    id: row.id,
    purchaseNumber: row.purchase_number,
    supplierId: row.supplier_id || undefined,
    supplierName: row.supplier_name,
    items,
    subtotal: row.subtotal,
    discount: row.discount,
    total,
    paidAmount,
    balanceDue: netDue,
    returnCredit,
    netAfterReturns: netDue,
    dueDate: row.due_date || undefined,
    status,
    payMethod: normalizePurchasePayMethod(row.pay_method),
    notes: row.notes || undefined,
    createdAt: row.created_at,
  };
}

app.get('/api/purchases', attachUser, requirePage('purchases'), async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const status = String(req.query.status || '').trim().toLowerCase();
    const from = String(req.query.from || '').trim().slice(0, 10);
    const to = String(req.query.to || '').trim().slice(0, 10);
    const limitRaw = parseInt(String(req.query.limit || ''), 10);
    const offsetRaw = parseInt(String(req.query.offset || ''), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
    const paged = limit > 0 || String(req.query.paged || '') === '1';

    const shopTz = resolveReportTz(req.query.timeZone || req.query.tz, getShopTimezone());
    const { startSql, endSql } = shopRangeUtcSql(from || null, to || null, shopTz);
    let rows = await commercialRepository.listPurchasesInRange({ startSql, endSql });
    if (status === 'paid' || status === 'partial' || status === 'unpaid') {
      rows = rows.filter((r) => {
        const st = r.status || purchasePayStatus(r.paid_amount, r.total);
        return st === status;
      });
    }
    if (q) {
      rows = rows.filter((r) => {
        const items = r.items || '';
        const hay = `${r.purchase_number || ''} ${r.supplier_name || ''} ${items}`.toLowerCase();
        return hay.includes(q);
      });
    }

    if (!paged) {
      // Same defensive cap as /api/invoices — filters above run in JS on the full
      // table, so this bounds only the final response payload, not the DB scan.
      const UNPAGED_CAP = 5000;
      return res.json(
        await Promise.all(
          rows.slice(0, UNPAGED_CAP).map((r) => mapPurchaseAsync(r, req.perms))
        )
      );
    }
    const total = rows.length;
    const pageLimit = limit || 50;
    const slice = rows.slice(offset, offset + pageLimit);
    res.json({
      items: await Promise.all(slice.map((r) => mapPurchaseAsync(r, req.perms))),
      total,
      limit: pageLimit,
      offset,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/purchases/:id', attachUser, requirePage('purchases'), async (req, res) => {
  try {
    const row = await commercialRepository.getPurchase(req.params.id);
    if (!row) return res.status(404).json({ error: 'Purchase not found' });
    res.json(await mapPurchaseAsync(row, req.perms));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/purchases', attachUser, requireAction('purchases.create'), async (req, res) => {
  try {
    const { supplierId, supplierName, items, discount, notes, paidAmount, dueDate, payMethod } =
      req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Add at least one item' });
    }

    const shopTzForClose = getShopTimezone();
    const todayBusinessDate = toDateKeyInTz(new Date().toISOString(), shopTzForClose);
    if (await isBusinessDateClosed(todayBusinessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot save: ${todayBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    const due =
      typeof dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? dueDate : null;

    let resolvedSupplierId = supplierId || null;
    let resolvedSupplierName = (supplierName || '').trim() || 'Walk-in Supplier';
    if (resolvedSupplierId) {
      const supplier = await suppliersRepository.getById(resolvedSupplierId);
      if (!supplier) {
        return res.status(400).json({ error: 'Supplier not found — pick from Supplier Master' });
      }
      resolvedSupplierId = supplier.id;
      resolvedSupplierName = supplier.name;
    }

    const batchMode = await stockService.isBatchInventoryEnabled();
    const normalizedItems = [];
    let subtotal = 0;

    for (const item of items) {
      if (!item?.productId) throw new Error('Each line needs a product');
      const product = await productsRepository.getById(item.productId);
      if (!product) throw new Error(`Item not found: ${item.productName || item.productId}`);

      const pack = resolveUnitsPerPack(product) || 0;
      const ordered = Math.max(0, Number(item.quantity) || 0);
      let received =
        item.receivedQty != null && item.receivedQty !== ''
          ? Number(item.receivedQty)
          : ordered;
      if (Number.isNaN(received)) received = ordered;
      if (received > ordered) {
        throw new Error(
          `${product.name}: received (${received}) cannot exceed ordered (${ordered})`
        );
      }
      received = Math.max(0, received);
      let looseQty = Math.max(0, Number(item.looseQty) || 0);
      if (!(pack > 1)) looseQty = 0;
      if (pack > 1 && looseQty >= pack) {
        throw new Error(
          `${product.name}: tablets must be less than pack size (${pack}). Use strips instead.`
        );
      }
      if (!Number.isInteger(received) || (looseQty && !Number.isInteger(looseQty))) {
        throw new Error(`${product.name}: use whole numbers for qty`);
      }

      const tradePrice = Number(item.tradePrice);
      const isFreeLine =
        item.freeSample === true ||
        item.isFree === true ||
        (typeof item.notes === 'string' && /\bfree\s*sample\b/i.test(item.notes));
      if (!Number.isFinite(tradePrice) || tradePrice < 0) {
        throw new Error(`Invalid trade price for ${product.name}`);
      }
      if (!(tradePrice > 0) && !isFreeLine) {
        throw new Error(
          `Trade price required for ${product.name} (mark freeSample/isFree for TP 0)`
        );
      }

      const batchNo = item.batchNo != null && item.batchNo !== '' ? item.batchNo : product.batch_no;
      const expiryDate =
        item.expiryDate != null && item.expiryDate !== '' ? item.expiryDate : product.expiry_date;

      if (batchMode && (received > 0 || looseQty > 0) && isMissingExpiry(expiryDate)) {
        throw new Error(`Expiry date required for ${product.name}`);
      }

      const lineTotal = linePurchaseAmount(
        { receivedQty: received, looseQty, tradePrice },
        pack
      );
      subtotal += lineTotal;
      normalizedItems.push({
        ...item,
        productId: product.id,
        productName: item.productName || product.name,
        sku: item.sku || product.sku,
        quantity: ordered,
        receivedQty: received,
        looseQty,
        tradePrice,
        total: lineTotal,
        batchNo: batchNo || '',
        expiryDate: expiryDate || null,
        updateTradePrice: !!item.updateTradePrice,
        unitsPerPack: pack > 1 ? pack : undefined,
      });
    }

    const hasReceive = normalizedItems.some(
      (i) => (i.receivedQty || 0) > 0 || (i.looseQty || 0) > 0
    );
    if (!hasReceive) {
      return res.status(400).json({
        error: 'Enter received strips or tablets — empty stock-in is not allowed',
      });
    }

    const rawDiscountAmt = Math.max(0, Number(discount) || 0);
    if (rawDiscountAmt > 0.001 && !canPerformAction(req.perms, 'discount.apply')) {
      return res.status(403).json({ error: 'Discount permission required' });
    }
    // Cap the stored discount at the subtotal so it can never read as a
    // "free bill plus extra" and pollute purchase/payables reports.
    const discountAmt = Math.min(rawDiscountAmt, Math.max(0, Number(subtotal) || 0));
    const billTotal = Math.max(0, Math.round((subtotal - discountAmt) * 100) / 100);
    const paid = Math.min(Math.max(0, Number(paidAmount) || 0), billTotal);
    const status = purchasePayStatus(paid, billTotal);
    const billPayMethod = paid > 0.001 ? normalizePurchasePayMethod(payMethod) : 'cash';

    if (!resolvedSupplierId && paid + 0.001 < billTotal) {
      return res.status(400).json({
        error: 'Credit / unpaid purchases require a supplier from Supplier Master (not walk-in)',
      });
    }

    const id = uuidv4();

    const { purchase, purchaseNumber } = await stockService.transaction(async (ops) => {
      const tx = ops.client;
      const txCommercialRepository = createCommercialRepository(tx);
      const storedItems = [];

      for (const item of normalizedItems) {
        const qty = Number(item.receivedQty) || 0;
        const looseQty = Math.max(0, Number(item.looseQty) || 0);
        if ((qty <= 0 && looseQty <= 0) || !item.productId) {
          storedItems.push(item);
          continue;
        }

        const product = await tx.products.findUnique({ where: { id: item.productId } });
        const tradePrice = Number(item.tradePrice);
        const canUpdateTp =
          item.updateTradePrice &&
          !Number.isNaN(tradePrice) &&
          (req.user.role === 'admin' || canPerformAction(req.perms, 'view.costPrice'));
        const nextCost = canUpdateTp ? tradePrice : product.cost_price;
        const batchNo = item.batchNo || '';
        const expiryDate = item.expiryDate || null;
        const pack = resolveUnitsPerPack(product) || 0;

        if (batchMode) {
          const batchId = await ops.addBatchStock({
            productId: item.productId,
            batchNo,
            expiryDate,
            quantity: qty,
            looseQty,
            costPrice: nextCost,
          });
          if (canUpdateTp) {
            await tx.products.update({
              where: { id: item.productId },
              data: { cost_price: tradePrice, updated_at: nowSqlText() },
            });
          }
          storedItems.push({ ...item, batchId, looseQty });
        } else if (pack > 1 && looseQty > 0) {
          let strips = (Number(product.stock) || 0) + qty;
          let loose = (Number(product.loose_qty) || 0) + looseQty;
          while (loose >= pack) {
            loose -= pack;
            strips += 1;
          }
          await tx.products.update({
            where: { id: item.productId },
            data: {
              stock: strips,
              loose_qty: loose,
              cost_price: nextCost,
              batch_no: batchNo || '',
              expiry_date: expiryDate || null,
              updated_at: nowSqlText(),
            },
          });
          storedItems.push({ ...item, looseQty });
        } else {
          await tx.products.update({
            where: { id: item.productId },
            data: {
              stock: (Number(product.stock) || 0) + qty,
              cost_price: nextCost,
              batch_no: batchNo || '',
              expiry_date: expiryDate || null,
              updated_at: nowSqlText(),
            },
          });
          storedItems.push({ ...item, looseQty });
        }
      }

      const purchaseNumber = await txCommercialRepository.nextPurchaseNumber();
      const created = await txCommercialRepository.createPurchase({
        id,
        purchase_number: purchaseNumber,
        supplier_id: resolvedSupplierId,
        supplier_name: resolvedSupplierName,
        items: JSON.stringify(storedItems),
        subtotal,
        discount: discountAmt,
        total: billTotal,
        notes: notes || null,
        paid_amount: paid,
        due_date: due,
        status,
        pay_method: billPayMethod,
      });
      return { purchase: created, purchaseNumber };
    });

    await writeAudit(req, {
      action: 'create',
      entity: 'purchase',
      entityId: id,
      summary: `Purchase ${purchaseNumber}: ${resolvedSupplierName} ${billTotal}`,
      meta: {
        ...purchaseAuditMeta({
          purchaseNumber,
          supplierName: resolvedSupplierName,
          total: billTotal,
          paidAmount: purchase.paid_amount,
          status: purchase.status,
          payMethod: purchase.pay_method,
          itemCount: (() => {
            try {
              return JSON.parse(purchase.items || '[]').length;
            } catch {
              return undefined;
            }
          })(),
          notes: purchase.notes,
        }),
        items: linesAuditMeta(
          (() => {
            try {
              return JSON.parse(purchase.items || '[]');
            } catch {
              return [];
            }
          })()
        ),
      },
    });
    res.status(201).json(await mapPurchaseAsync(purchase, req.perms));
  } catch (error) {
    const msg = String(error.message || '');
    const status =
      msg.includes('required') ||
      msg.includes('not found') ||
      msg.includes('Invalid') ||
      msg.includes('must be') ||
      msg.includes('whole number') ||
      msg.includes('Expiry') ||
      msg.includes('cannot exceed')
        ? 400
        : 500;
    res.status(status).json({ error: error.message });
  }
});

app.delete('/api/purchases/:id', attachUser, requireAction('purchases.delete'), async (req, res) => {
  try {
    const { id } = req.params;
    const purchase = await commercialRepository.getPurchase(id);
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

    const purchaseBusinessDate = toDateKeyInTz(purchase.created_at, getShopTimezone());
    if (await isBusinessDateClosed(purchaseBusinessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot delete: ${purchaseBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    const linkedReturns = await commercialRepository.countPurchaseReturns(id);
    if (linkedReturns > 0) {
      return res.status(400).json({
        error: `Cannot delete: ${linkedReturns} purchase return(s) linked. Delete returns first.`,
      });
    }

    const payRows = await suppliersRepository.listPaymentAllocationRows(purchase.supplier_id || '');
    for (const pay of payRows) {
      const allocs = (() => {
        try {
          const p = JSON.parse(pay.allocations || '[]');
          return Array.isArray(p) ? p : [];
        } catch {
          return [];
        }
      })();
      if (allocs.some((a) => (a.purchaseId || a.purchase_id) === id)) {
        return res.status(400).json({
          error: `Cannot delete: supplier payment ${pay.payment_number} is allocated to this bill. Delete/reverse the payment first.`,
        });
      }
    }

    const items = JSON.parse(purchase.items || '[]');
    const batchMode = await stockService.isBatchInventoryEnabled();

    await stockService.transaction(async (ops) => {
      const tx = ops.client;
      const txCommercialRepository = createCommercialRepository(tx);
      for (const item of items) {
        const qty =
          item.receivedQty != null ? Number(item.receivedQty) || 0 : Number(item.quantity) || 0;
        const looseQty = Math.max(0, Number(item.looseQty) || 0);
        if ((qty <= 0 && looseQty <= 0) || !item.productId) continue;
        const product = await tx.products.findUnique({ where: { id: item.productId } });
        if (!product) {
          throw new Error(`Cannot reverse: item missing (${item.productName || item.productId})`);
        }
        const pack = resolveUnitsPerPack(product) || 0;
        if (batchMode) {
          if (!item.batchId) {
            throw new Error(
              `Cannot reverse ${product.name}: missing batch id (legacy bill — use Stock Adjust)`
            );
          }
          if (pack > 1) {
            await ops.deductTabletsFromBatch(item.batchId, qty * pack + looseQty, pack);
            await ops.syncProductFromBatches(item.productId);
          } else {
            const taken = await ops.reduceBatchStock(item.batchId, qty, { exact: true });
            if (taken !== qty) {
              throw new Error(
                `Cannot reverse ${product.name}: batch qty short (need ${qty}, got ${taken})`
              );
            }
          }
        } else if (pack > 1) {
          const need = qty * pack + looseQty;
          const avail = productTabletsAvailable(product, pack);
          if (avail + 0.001 < need) {
            throw new Error(
              `Cannot reverse ${product.name}: stock short (need ${need} tabs, have ${avail})`
            );
          }
          await ops.deductTabletsFromProduct(product, need, pack);
        } else {
          const stock = Number(product.stock) || 0;
          if (stock + 0.001 < qty) {
            throw new Error(
              `Cannot reverse ${product.name}: stock short (need ${qty}, have ${stock})`
            );
          }
          await tx.products.update({
            where: { id: item.productId },
            data: { stock: stock - qty, updated_at: nowSqlText() },
          });
        }
      }
      await txCommercialRepository.deletePurchase(id);
    });

    await writeAudit(req, {
      action: 'delete',
      entity: 'purchase',
      entityId: id,
      summary: `Deleted purchase ${purchase.purchase_number}`,
      meta: purchaseAuditMeta({
        purchaseNumber: purchase.purchase_number,
        supplierName: purchase.supplier_name,
        total: purchase.total,
        paidAmount: purchase.paid_amount,
        status: purchase.status,
        payMethod: purchase.pay_method,
        notes: purchase.notes,
      }),
    });
    res.json({ message: 'Purchase deleted and stock reversed' });
  } catch (error) {
    const msg = String(error.message || '');
    const status =
      msg.includes('Cannot') ||
      msg.includes('linked') ||
      msg.includes('allocated') ||
      msg.includes('short') ||
      msg.includes('missing batch')
        ? 400
        : 500;
    res.status(status).json({ error: error.message });
  }
});

// ===================== CUSTOMER ROUTES =====================

function mapCustomerRow(c, extra = {}) {
  return {
    id: c.id,
    name: c.name,
    email: c.email || undefined,
    phone: c.phone || '',
    address: c.address || undefined,
    notes: c.notes || undefined,
    openingBalance: Number(c.opening_balance) || 0,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
    ...extra,
  };
}

// Get customers — optional q / limit / offset (paged includes invoice stats)
app.get('/api/customers', attachUser, async (req, res) => {
  try {
    if (!canReadCustomers(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const q = String(req.query.q || '').trim();
    const limitRaw = parseInt(String(req.query.limit || ''), 10);
    const offsetRaw = parseInt(String(req.query.offset || ''), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(5000, Math.max(1, limitRaw)) : 0;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
    const paged = limit > 0 || String(req.query.paged || '') === '1';
    const withStats = paged || String(req.query.stats || '') === '1';

    if (!paged) {
      // Default-capped even in the "unpaged" shape, so a caller that forgets to pass
      // limit/paged can't pull the entire customer table on every load.
      const customers = await customersRepository.list({ q });
      return res.json(customers.map(mapCustomerRow));
    }

    const pageLimit = limit || 100;
    const [total, customers] = await Promise.all([
      customersRepository.count({ q }),
      customersRepository.list({ q, limit: pageLimit, offset }),
    ]);

    const items = await Promise.all(
      customers.map(async (c) => {
        const row = mapCustomerRow(c, {
          openingLocked: await customerCredit.customerHasLedgerActivity(c.id),
        });
        if (!withStats) return row;
        const st = await customersRepository.invoiceStats(c.id);
        return {
          ...row,
          bills: st.bills,
          spent: st.spent,
          lastAt: st.lastAt,
        };
      })
    );

    let summary = { total, withSales: 0, totalSpent: 0 };
    if (withStats) {
      summary = await customersRepository.summaryWithSales({ q });
      if (!summary.total) summary.total = total;
    }

    res.json({
      items,
      total,
      limit: pageLimit,
      offset,
      summary,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/customers/:id', attachUser, async (req, res) => {
  try {
    if (!canReadCustomers(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const row = await customersRepository.getById(req.params.id);
    if (!row) return res.status(404).json({ error: 'Customer not found' });
    res.json(
      mapCustomerRow(row, {
        openingLocked: await customerCredit.customerHasLedgerActivity(row.id),
        due: await customerCredit.customerCreditBalance(row.id),
      })
    );
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create customer
app.post('/api/customers', attachUser, requireAction('customers.create'), async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const phone = String(req.body.phone || '').trim();
    if (!name || !phone) {
      return res.status(400).json({ error: 'Customer name and phone are required' });
    }
    const email = req.body.email?.trim() || null;
    const address = req.body.address?.trim() || null;
    const notes = req.body.notes?.trim() || null;
    const opening = Math.max(0, Number(req.body.openingBalance) || 0);
    if (opening > 0 && req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Only admin can set customer opening balance' });
    }

    if (await customersRepository.phoneTaken(phone)) {
      return res.status(400).json({ error: 'A customer with this phone already exists' });
    }
    // Note: intentionally no duplicate-name block — many unrelated pharmacy customers
    // legitimately share common names. Phone number is the real uniqueness check above.

    const id = uuidv4();
    const customer = await customersRepository.create({
      id,
      name,
      email,
      phone,
      address,
      notes,
      opening_balance: opening,
    });
    await writeAudit(req, {
      action: 'create',
      entity: 'customer',
      entityId: id,
      summary: `Created customer ${name}`,
      meta: partyAuditMeta(customer, 'customer'),
    });

    res.status(201).json(mapCustomerRow(customer));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update customer
app.put('/api/customers/:id', attachUser, requireAction('customers.edit'), async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await customersRepository.getById(id);
    if (!existing) return res.status(404).json({ error: 'Customer not found' });

    const name =
      req.body.name !== undefined ? String(req.body.name || '').trim() : String(existing.name || '').trim();
    const phone =
      req.body.phone !== undefined
        ? String(req.body.phone || '').trim()
        : String(existing.phone || '').trim();
    if (!name || !phone) {
      return res.status(400).json({ error: 'Customer name and phone are required' });
    }

    if (await customersRepository.phoneTaken(phone, id)) {
      return res.status(400).json({ error: 'A customer with this phone already exists' });
    }
    // Note: intentionally no duplicate-name block — see POST /api/customers above.

    const email =
      req.body.email !== undefined ? req.body.email?.trim() || null : existing.email;
    const address =
      req.body.address !== undefined ? req.body.address?.trim() || null : existing.address;
    const notes =
      req.body.notes !== undefined ? req.body.notes?.trim() || null : existing.notes;
    const prevOpening = Number(existing.opening_balance) || 0;
    let opening = prevOpening;
    if (req.body.openingBalance !== undefined) {
      const nextOpening = Math.max(0, Number(req.body.openingBalance) || 0);
      if (Math.abs(nextOpening - prevOpening) > 0.001 && req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Only admin can change customer opening balance' });
      }
      if (
        Math.abs(nextOpening - prevOpening) > 0.001 &&
        (await customerCredit.customerHasLedgerActivity(id))
      ) {
        return res.status(400).json({
          error:
            'Opening balance is locked after invoices, returns, payments, or quotations. Use credit collect / sale return instead.',
        });
      }
      opening = nextOpening;
    }

    const customer = await customersRepository.update(id, {
      name,
      email,
      phone,
      address,
      notes,
      opening_balance: opening,
    });
    if (name !== existing.name) {
      await customersRepository.syncRelatedCustomerNames(id, name);
    }

    const customerChanges = collectChanges(
      {
        name: existing.name,
        phone: existing.phone,
        email: existing.email,
        address: existing.address,
        notes: existing.notes,
        openingBalance: existing.opening_balance,
      },
      {
        name,
        phone,
        email,
        address,
        notes,
        openingBalance: opening,
      }
    );
    await writeAudit(req, {
      action: 'update',
      entity: 'customer',
      entityId: id,
      summary: `Updated customer ${name}${changesSummarySuffix(customerChanges)}`,
      meta: withChangesMeta(undefined, customerChanges),
    });
    res.json(mapCustomerRow(customer));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete customer
app.delete('/api/customers/:id', attachUser, requireAction('customers.delete'), async (req, res) => {
  try {
    const existing = await customersRepository.getById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Customer not found' });

    const {
      invoiceCount,
      returnCount,
      paymentCount,
      quotationCount,
      heldCount,
    } = await customersRepository.deleteBlockers(req.params.id);
    const due = await customerCredit.customerCreditBalance(req.params.id);
    if (
      invoiceCount > 0 ||
      returnCount > 0 ||
      paymentCount > 0 ||
      quotationCount > 0 ||
      heldCount > 0 ||
      Math.abs(due) > 0.001
    ) {
      return res.status(400).json({
        error: `Cannot delete customer with history (invoices ${invoiceCount}, returns ${returnCount}, payments ${paymentCount}, quotations ${quotationCount}, held bills ${heldCount}, due ${due}). Clear credit first or keep the master for records.`,
      });
    }

    await customersRepository.delete(req.params.id);
    await writeAudit(req, {
      action: 'delete',
      entity: 'customer',
      entityId: req.params.id,
      summary: `Deleted customer ${existing.name}`,
      meta: partyAuditMeta(existing, 'customer'),
    });
    res.json({ message: 'Customer deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== INVOICE ROUTES =====================

async function mapInvoice(row, perms, extras = {}) {
  const createdBy = row.created_by || extras.createdBy || null;
  let createdByName = extras.createdByName;
  if (createdByName == null && createdBy) {
    try {
      const u = await authRepository.getUserById(createdBy);
      createdByName = u?.full_name || '';
    } catch {
      createdByName = '';
    }
  }
  return stripInvoice({
    id: row.id,
    invoiceNumber: row.invoice_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    items: JSON.parse(row.items || '[]'),
    subtotal: row.subtotal,
    discount: row.discount,
    tax: row.tax ?? 0,
    total: row.total,
    profit: row.profit,
    paymentMethod: row.payment_method || 'cash',
    cashAmount: row.cash_amount ?? 0,
    cardAmount: row.card_amount ?? 0,
    creditAmount: row.credit_amount ?? 0,
    bankAmount: row.bank_amount ?? 0,
    chequeAmount: row.cheque_amount ?? 0,
    jazzcashAmount: row.jazzcash_amount ?? 0,
    easypaisaAmount: row.easypaisa_amount ?? 0,
    salesman: row.salesman || undefined,
    createdBy: createdBy || undefined,
    createdByName: createdByName || undefined,
    createdAt: row.created_at,
    notes: row.notes,
    ...(extras.returnCount != null ? { returnCount: Number(extras.returnCount) || 0 } : {}),
  }, perms);
}

/** Batch return counts for a page of invoices (avoids N+1). */
function returnCountsByInvoiceIds(ids) {
  return salesRepository.returnCountsByInvoiceIds(ids);
}

/** Resolve payment portions for an invoice row (legacy-safe). */
// invoicePaymentSplit / invoiceCreditPortion imported from customerCredit.js

// Get invoices — optional q / from / to / limit / offset
app.get('/api/invoices', attachUser, async (req, res) => {
  try {
    if (!canReadInvoices(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const q = String(req.query.q || '').trim();
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const timeZone =
      typeof req.query.tz === 'string' && req.query.tz.trim()
        ? req.query.tz.trim()
        : getShopTimezone();
    const limitRaw = parseInt(String(req.query.limit || ''), 10);
    const offsetRaw = parseInt(String(req.query.offset || ''), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
    const paged = limit > 0 || String(req.query.paged || '') === '1';

    // Shop-TZ business dates (same calendar as Day Close) — not SQLite date(created_at) UTC
    const { startSql, endSql } = shopRangeUtcSql(from, to, timeZone);

    if (!paged) {
      // Defensive cap even for the legacy "give me everything" shape — a shop with
      // years of history could otherwise load its entire invoice table (and every
      // line-item JSON blob) into memory on a single unbounded request.
      const UNPAGED_CAP = 5000;
      const invoices = await salesRepository.listInvoices({
        q,
        startSql,
        endSql,
        limit: UNPAGED_CAP,
      });
      const counts = await returnCountsByInvoiceIds(invoices.map((i) => i.id));
      return res.json(
        await Promise.all(
          invoices.map((i) => mapInvoice(i, req.perms, { returnCount: counts[i.id] || 0 }))
        )
      );
    }

    const [aggregates, invoices] = await Promise.all([
      salesRepository.invoiceAggregates({ q, startSql, endSql }),
      salesRepository.listInvoices({
        q,
        startSql,
        endSql,
        limit: limit || 100,
        offset,
      }),
    ]);
    const counts = await returnCountsByInvoiceIds(invoices.map((i) => i.id));
    const items = await Promise.all(
      invoices.map((i) => mapInvoice(i, req.perms, { returnCount: counts[i.id] || 0 }))
    );
    let itemsSold = 0;
    for (const inv of items) {
      for (const line of inv.items || []) itemsSold += Number(line.quantity) || 0;
    }
    res.json({
      items,
      total: Number(aggregates.count) || 0,
      limit: limit || 100,
      offset,
      summary: {
        count: Number(aggregates.count) || 0,
        sales: Number(aggregates.sales) || 0,
        discount: Number(aggregates.discount) || 0,
        ...(canPerformAction(req.perms, 'view.profit')
          ? { profit: Number(aggregates.profit) || 0 }
          : {}),
        /** Qty sold on the current page only (full-period qty would require scanning all item JSON). */
        itemsPage: itemsSold,
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get invoice count
app.get('/api/invoices/count', attachUser, async (req, res) => {
  try {
    if (!canReadInvoices(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    res.json({ count: await salesRepository.countInvoices() });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function escapeCsvCell(value) {
  const s = value == null ? '' : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** CSV export — all invoices matching current Sale Register filters (not just one page). */
app.get('/api/invoices/export', attachUser, async (req, res) => {
  try {
    if (!canReadInvoices(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const q = String(req.query.q || '').trim();
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const timeZone =
      typeof req.query.tz === 'string' && req.query.tz.trim()
        ? req.query.tz.trim()
        : getShopTimezone();

    const { startSql, endSql } = shopRangeUtcSql(from, to, timeZone);
    // Cap unbounded exports so a full-history dump cannot OOM the process.
    const EXPORT_CAP = 10000;
    const invoiceRows = await salesRepository.listInvoices({
      q,
      startSql,
      endSql,
      limit: EXPORT_CAP,
    });
    const rows = await Promise.all(invoiceRows.map((i) => mapInvoice(i, req.perms)));
    if (rows.length >= EXPORT_CAP && !from && !to) {
      // Prefer a date range for large histories — still return the newest N rows.
    }

    const includeProfit = canPerformAction(req.perms, 'view.profit');
    const headers = [
      'invoiceNumber',
      'businessDate',
      'createdAt',
      'customer',
      'subtotal',
      'discount',
      'total',
      ...(includeProfit ? ['profit'] : []),
      'tax',
      'paymentMethod',
      'cash',
      'card',
      'bank',
      'cheque',
      'jazzcash',
      'easypaisa',
      'credit',
      'salesman',
      'remarks',
    ];

    const lines = [headers.join(',')];
    for (const inv of rows) {
      const cells = [
        escapeCsvCell(inv.invoiceNumber),
        escapeCsvCell(toDateKeyInTz(inv.createdAt, timeZone)),
        escapeCsvCell(inv.createdAt),
        escapeCsvCell(inv.customerName),
        escapeCsvCell(inv.subtotal),
        escapeCsvCell(inv.discount),
        escapeCsvCell(inv.total),
      ];
      if (includeProfit) cells.push(escapeCsvCell(inv.profit));
      const paySplit = invoicePaymentSplit({
        total: inv.total,
        cash_amount: inv.cashAmount,
        card_amount: inv.cardAmount,
        bank_amount: inv.bankAmount,
        cheque_amount: inv.chequeAmount,
        jazzcash_amount: inv.jazzcashAmount,
        easypaisa_amount: inv.easypaisaAmount,
        credit_amount: inv.creditAmount,
        payment_method: inv.paymentMethod,
      });
      cells.push(
        escapeCsvCell(inv.tax ?? 0),
        escapeCsvCell(inv.paymentMethod || ''),
        escapeCsvCell(paySplit.cash),
        escapeCsvCell(paySplit.card),
        escapeCsvCell(paySplit.bank),
        escapeCsvCell(paySplit.cheque),
        escapeCsvCell(paySplit.jazzcash),
        escapeCsvCell(paySplit.easypaisa),
        escapeCsvCell(paySplit.credit),
        escapeCsvCell(inv.salesman || ''),
        escapeCsvCell(inv.notes || '')
      );
      lines.push(cells.join(','));
    }

    const rangeHint =
      from && to ? `${from}_to_${to}` : from ? `from_${from}` : to ? `to_${to}` : 'all';
    const filename = `sale-register-${rangeHint}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Export-Count', String(rows.length));
    res.setHeader('X-Export-Filename', filename);
    res.send('\uFEFF' + lines.join('\n'));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/invoices/:id', attachUser, async (req, res) => {
  try {
    if (!canReadInvoices(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const row = await salesRepository.getInvoice(req.params.id);
    if (!row) return res.status(404).json({ error: 'Invoice not found' });
    const counts = await returnCountsByInvoiceIds([row.id]);
    res.json(await mapInvoice(row, req.perms, { returnCount: counts[row.id] || 0 }));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create invoice
app.post('/api/invoices', attachUser, requirePage('pos'), async (req, res) => {
  try {
    const {
      customerId,
      customerName,
      items,
      subtotal,
      discount,
      tax,
      total,
      notes,
      paymentMethod,
      cashAmount,
      cardAmount,
      creditAmount,
      bankAmount,
      chequeAmount,
      jazzcashAmount,
      easypaisaAmount,
      salesman,
    } = req.body;

    const shopTzForClose = getShopTimezone();
    const todayBusinessDate = toDateKeyInTz(new Date().toISOString(), shopTzForClose);
    if (await isBusinessDateClosed(todayBusinessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot save: ${todayBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    if (discount > 0 && !req.perms.actions.includes('discount.apply') && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Discount not allowed for this account' });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one item is required' });
    }
    const badItem = items.find((it) => !it.productId || !(Number(it.quantity) > 0));
    if (badItem) {
      return res.status(400).json({ error: `Invalid quantity for ${badItem.productName || 'item'}` });
    }

    // Defense-in-depth: don't just trust the client's line prices / subtotal / total.
    // Verify each line price matches the product's retail or wholesale catalog price
    // (converted for loose/tablet sales), unless the account is allowed manual price
    // overrides — then verify subtotal/total are internally consistent with the lines.
    const canOverridePrice = req.user.role === 'admin' || req.perms.actions.includes('discount.apply');
    let expectedSubtotal = 0;
    for (const item of items) {
      const qty = Number(item.quantity) || 0;
      if (qty <= 0 || !item.productId) continue;
      const productRow = await productsRepository.getById(item.productId);
      if (!productRow) continue;
      const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
      const saleUnit = pickSaleUnit(item, productRow);
      const toUnitPrice = (stripPrice) => (pack > 1 && saleUnit === 'loose' ? stripPrice / pack : stripPrice);
      const retailUnit = toUnitPrice(Number(productRow.selling_price) || 0);
      const wholesaleStrip = Number(productRow.wholesale_price) || 0;
      const candidates = [retailUnit];
      const canWholesale =
        req.user.role === 'admin' || req.perms.actions.includes('pos.wholesale');
      if (wholesaleStrip > 0 && canWholesale) candidates.push(toUnitPrice(wholesaleStrip));
      const sentPrice = Number(item.sellingPrice) || 0;
      const matchesCatalog = candidates.some((c) => Math.abs(c - sentPrice) <= Math.max(0.02, c * 0.01));
      if (!matchesCatalog && !canOverridePrice) {
        return res.status(403).json({
          error: `Price override not allowed for "${productRow.name || item.productName || 'item'}" on this account`,
        });
      }
      expectedSubtotal += Math.round(qty * sentPrice * 100) / 100;
    }
    const clientSubtotal = Number(subtotal) || 0;
    if (Math.abs(expectedSubtotal - clientSubtotal) > Math.max(0.05, expectedSubtotal * 0.01)) {
      return res.status(400).json({
        error: `Bill subtotal (${clientSubtotal.toFixed(2)}) does not match item lines (${expectedSubtotal.toFixed(2)})`,
      });
    }
    const discountNum = Math.max(0, Number(discount) || 0);
    if (discountNum > clientSubtotal + 0.02) {
      return res.status(400).json({ error: 'Discount cannot exceed bill subtotal' });
    }

    const tplForTax = await getTemplateConfig();
    const taxEnabled = Boolean(tplForTax.taxEnabled);
    const taxRatePercent = Number(tplForTax.taxRatePercent) || 0;
    const taxable = Math.max(0, Math.round((clientSubtotal - discountNum) * 100) / 100);
    const serverTax =
      taxEnabled && taxRatePercent > 0
        ? Math.round(((taxable * Math.min(100, Math.max(0, taxRatePercent))) / 100) * 100) / 100
        : 0;
    const clientTax = Math.max(0, Number(tax) || 0);
    if (!taxEnabled && clientTax > 0.02) {
      return res.status(400).json({ error: 'Tax is disabled in Settings — send tax as 0' });
    }
    if (taxEnabled && Math.abs(clientTax - serverTax) > 0.05) {
      return res.status(400).json({
        error: `Tax (${clientTax.toFixed(2)}) does not match shop rate ${taxRatePercent}% (${serverTax.toFixed(2)})`,
      });
    }
    const taxAmount = taxEnabled ? serverTax : 0;
    const expectedTotal = Math.round((clientSubtotal - discountNum + taxAmount) * 100) / 100;
    const clientTotal = Number(total) || 0;
    if (Math.abs(expectedTotal - clientTotal) > 0.05) {
      return res.status(400).json({
        error: `Bill total (${clientTotal.toFixed(2)}) does not match subtotal - discount + tax (${expectedTotal.toFixed(2)})`,
      });
    }

    const allowedMethods = [
      'cash',
      'card',
      'credit',
      'bank',
      'cheque',
      'jazzcash',
      'easypaisa',
      'mixed',
    ];
    const method = allowedMethods.includes(paymentMethod) ? paymentMethod : 'cash';

    const billTotal = Number(total) || 0;
    let cash = Math.max(0, Number(cashAmount) || 0);
    let card = Math.max(0, Number(cardAmount) || 0);
    let credit = Math.max(0, Number(creditAmount) || 0);
    let bank = Math.max(0, Number(bankAmount) || 0);
    let cheque = Math.max(0, Number(chequeAmount) || 0);
    let jazzcash = Math.max(0, Number(jazzcashAmount) || 0);
    let easypaisa = Math.max(0, Number(easypaisaAmount) || 0);

    if (cash + card + credit + bank + cheque + jazzcash + easypaisa <= 0) {
      if (method === 'card') card = billTotal;
      else if (method === 'credit') credit = billTotal;
      else if (method === 'bank') bank = billTotal;
      else if (method === 'cheque') cheque = billTotal;
      else if (method === 'jazzcash') jazzcash = billTotal;
      else if (method === 'easypaisa') easypaisa = billTotal;
      else if (method === 'mixed') {
        return res.status(400).json({
          error: 'Mixed payment requires cash/card/credit (etc.) amounts that sum to the bill total',
        });
      }
      else cash = billTotal;
    }

    const allocated =
      (method === 'cash' ? Math.min(cash, billTotal) : cash) +
      card +
      credit +
      bank +
      cheque +
      jazzcash +
      easypaisa;
    if (method === 'cash') {
      if (cash + 0.001 < billTotal) {
        return res.status(400).json({ error: 'Cash received is less than bill total' });
      }
      // Cash bills must not sneak credit/card/etc. amounts onto the invoice (fake AR).
      const otherTenders = card + credit + bank + cheque + jazzcash + easypaisa;
      if (otherTenders > 0.001) {
        return res.status(400).json({
          error: 'Cash payment cannot include other tender amounts. Use Mixed payment.',
        });
      }
    } else if (Math.abs(allocated - billTotal) > 0.02) {
      return res.status(400).json({
        error: `Payment split (${allocated.toFixed(2)}) must equal bill total (${billTotal.toFixed(2)})`,
      });
    }

    if ((method === 'credit' || credit > 0) && !customerId) {
      return res.status(400).json({ error: 'Select a customer for credit sales' });
    }

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Bill must have at least one item' });
    }

    const tpl = await getTemplateConfig();
    const batchMode = Boolean(tpl.showBatchExpiry);
    const managerOverridePin = req.body.managerOverridePin;
    let overrideAuthorized = false;
    const overrideLines = [];

    const isAdminUser = req.user?.role === 'admin';
    const pinUserId = req.user?.id || 'anon';

    const authorizeManagerOverride = async () => {
      if (overrideAuthorized) return { ok: true };
      if (!managerOverridePin) return { ok: false, needsPin: true };
      const pinResult = attemptManagerPin(tpl, managerOverridePin, pinUserId);
      if (!pinResult.ok) {
        if (pinResult.locked && pinResult.fails) {
          await writeAudit(req, {
            action: 'auth.manager_pin_lock',
            entity: 'auth',
            entityId: pinUserId,
            summary: 'Manager PIN locked after repeated failures',
            meta: { fails: pinResult.fails, source: 'invoice' },
          });
        } else if (pinResult.status === 403) {
          await writeAudit(req, {
            action: 'auth.manager_pin_fail',
            entity: 'auth',
            entityId: pinUserId,
            summary: 'Failed manager PIN verification',
            meta: { fails: pinResult.fails, source: 'invoice' },
          });
        }
        return pinResult;
      }
      overrideAuthorized = true;
      return { ok: true };
    };

    // Expiry enforcement applies whenever product/batch has dates — not only in batch mode.
    for (const item of items) {
      const pid = item?.productId;
      if (!pid) continue;
      const product = await productsRepository.getById(pid);
      const check = await validateSaleItemExpiry(stockService, item, product?.name || item.productName, {
        batchMode,
        allowExpired: false,
      });
      if (!check.ok) {
        if (isAdminUser) {
          overrideAuthorized = true;
        } else {
          const auth = await authorizeManagerOverride();
          if (!auth.ok && !auth.needsPin) {
            return res.status(auth.status).json({ error: auth.error });
          }
        }
        if (!overrideAuthorized) {
          return res.status(400).json({ error: check.error });
        }
        overrideLines.push(item);
      }
    }

    // Manual batch pick that skips FEFO/sellable head requires manager PIN (or admin).
    if (batchMode) {
      for (const item of items) {
        const pid = item?.productId;
        const pickedId = item?.batchId ? String(item.batchId) : '';
        if (!pid || !pickedId) continue;
        const head =
          (await stockService.getSellableHeadBatch(pid)) || (await stockService.getFefoHeadBatch(pid));
        if (!head?.id || head.id === pickedId) continue;
        if (isAdminUser) {
          overrideAuthorized = true;
          continue;
        }
        const auth = await authorizeManagerOverride();
        if (!auth.ok && !auth.needsPin) {
          return res.status(auth.status).json({ error: auth.error });
        }
        if (!overrideAuthorized) {
          const product = await productsRepository.getById(pid);
          const name = product?.name || item.productName || 'item';
          return res.status(400).json({
            error: `Non-FEFO batch for ${name}: manager PIN required to sell a later batch`,
          });
        }
      }
    }

    const id = uuidv4();
    const storedItems = [];

    const { invoice, invoiceNumber } = await stockService.transaction(async (ops) => {
      const tx = ops.client;
      const txSalesRepository = createSalesRepository(tx);
      const invoiceNumber = await txSalesRepository.nextInvoiceNumber();

      for (const item of items) {
        const qty = Number(item.quantity) || 0;
        if (qty <= 0 || !item.productId) {
          storedItems.push(item);
          continue;
        }

        if (batchMode) {
          const productRow = await tx.products.findUnique({ where: { id: item.productId } });
          const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
          const saleUnit = pickSaleUnit(item, productRow);
          const storedLine = {
            ...item,
            lineId: item.lineId || uuidv4(),
            saleUnit,
            unitsPerPack: pack > 0 ? pack : undefined,
          };

          if (pack > 1) {
            const tablets = saleQtyToTablets(qty, saleUnit, pack);
            const allocations = item.batchId
              ? await ops.deductTabletsFromBatch(item.batchId, tablets, pack)
              : await ops.deductTabletsFefo(item.productId, tablets, pack, {
                  // Never trust client expiryOverride — only PIN/admin-gated overrideLines.
                  allowExpired: overrideLines.includes(item),
                });
            await ops.syncProductFromBatches(item.productId);
            const lineCost = allocations.reduce(
              (sum, a) => sum + (Number(a.qty) || 0) * ((Number(a.costPrice) || 0) / pack),
              0
            );
            const avgCost = qty > 0 ? lineCost / qty : Number(item.costPrice) || 0;
            storedItems.push({
              ...storedLine,
              costPrice: avgCost,
              batchAllocations: allocations,
            });
          } else {
            const allocations = item.batchId
              ? await ops.deductFromBatch(item.batchId, qty)
              : await ops.deductFefo(item.productId, qty, {
                  // Never trust client expiryOverride — only PIN/admin-gated overrideLines.
                  allowExpired: overrideLines.includes(item),
                });
            const lineCost = allocations.reduce((sum, a) => sum + a.qty * a.costPrice, 0);
            const avgCost = qty > 0 ? lineCost / qty : Number(item.costPrice) || 0;
            storedItems.push({
              ...storedLine,
              costPrice: avgCost,
              batchAllocations: allocations,
            });
          }
        } else {
          const productRow = await tx.products.findUnique({ where: { id: item.productId } });
          const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
          const saleUnit = pickSaleUnit(item, productRow);
          const storedLine = {
            ...item,
            lineId: item.lineId || uuidv4(),
            saleUnit,
            unitsPerPack: pack > 0 ? pack : undefined,
          };
          if (pack > 1) {
            const tablets = saleQtyToTablets(qty, saleUnit, pack);
            await ops.deductTabletsFromProduct(productRow, tablets, pack);
          } else {
            const currentStock = Number(productRow?.stock) || 0;
            if (currentStock < qty) {
              throw new Error(`Insufficient stock for ${productRow?.name || item.productName || 'item'}`);
            }
            const stockResult = await tx.products.updateMany({
              where: { id: item.productId, stock: { gte: qty } },
              data: { stock: { decrement: qty }, updated_at: nowSqlText() },
            });
            if (!stockResult.count) {
              throw new Error(
                `Insufficient stock for ${productRow?.name || item.productName || 'item'}`
              );
            }
          }
          // Never trust client cost for COGS — cashiers without view.costPrice send 0,
          // which would inflate serverProfit. Batch path already overwrites from allocations.
          // Loose tablet lines must use per-tablet cost (strip cost / pack), same as quote convert.
          {
            const stripCost = Number(productRow?.cost_price) || 0;
            const packForCost = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
            const saleUnitForCost = pickSaleUnit(item, productRow);
            storedLine.costPrice =
              packForCost > 1 && saleUnitForCost === 'loose'
                ? stripCost / packForCost
                : stripCost;
          }
          storedItems.push(storedLine);
        }
      }

      const invForProfit = { subtotal: clientSubtotal, discount: discountNum };
      let serverProfit = 0;
      for (const line of storedItems) {
        const netRev = invoiceLineNetRevenue(line, invForProfit);
        serverProfit += netRev - invoiceLineCogs(line);
      }
      serverProfit = Math.round(serverProfit * 100) / 100;

      const invoice = await txSalesRepository.createInvoice({
        id,
        invoice_number: invoiceNumber,
        customer_id: customerId || null,
        customer_name: customerName,
        items: JSON.stringify(storedItems),
        subtotal,
        discount: discountNum,
        tax: Math.max(0, taxAmount),
        total,
        profit: serverProfit,
        payment_method: method,
        cash_amount: cash,
        card_amount: card,
        credit_amount: credit,
        bank_amount: bank,
        cheque_amount: cheque,
        jazzcash_amount: jazzcash,
        easypaisa_amount: easypaisa,
        notes: notes || null,
        salesman: typeof salesman === 'string' ? salesman.trim() : '',
        created_by: req.user?.id || null,
      });

      return { invoice, invoiceNumber };
    });

    await writeAudit(req, {
      action: 'create',
      entity: 'invoice',
      entityId: id,
      summary: `Sale ${invoiceNumber}`,
      meta: {
        ...invoiceAuditMeta({
          invoiceNumber,
          customerName: invoice.customer_name,
          paymentMethod: invoice.payment_method,
          subtotal: invoice.subtotal,
          discount: invoice.discount,
          tax: invoice.tax,
          total: invoice.total,
          profit: invoice.profit,
          itemCount: (() => {
            try {
              return JSON.parse(invoice.items || '[]').length;
            } catch {
              return undefined;
            }
          })(),
          cash: invoice.cash_amount,
          card: invoice.card_amount,
          credit: invoice.credit_amount,
          notes: invoice.notes,
        }),
        items: linesAuditMeta(
          (() => {
            try {
              return JSON.parse(invoice.items || '[]');
            } catch {
              return [];
            }
          })()
        ),
      },
    });
    if (overrideLines.length > 0) {
      const overrideDescriptions = await Promise.all(
        overrideLines.map((item) => describeExpiryOverrideItem(stockService, item, batchMode))
      );
      await writeAudit(req, {
        action: 'override',
        entity: 'invoice',
        entityId: id,
        summary: `Manager expiry override on ${invoiceNumber}: ${overrideDescriptions.join('; ')}`,
        meta: {
          invoiceNumber,
          items: overrideLines.map((item) => ({
            productName: item.productName,
            quantity: item.quantity,
            batchNo: item.batchNo,
            expiryDate: item.expiryDate,
          })),
        },
      });
    }
    res.status(201).json(await mapInvoice(invoice, req.perms));
  } catch (error) {
    const status = /insufficient stock|expired|not found|does not match|cannot exceed|closed business day/i.test(
      error.message
    )
      ? 400
      : 500;
    res.status(status).json({ error: error.message });
  }
});

// Delete invoice
app.delete('/api/invoices/:id', attachUser, requireAction('invoices.delete'), async (req, res) => {
  try {
    const { id } = req.params;

    const invoice = await salesRepository.getInvoice(id);
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    const shopTz = getShopTimezone();
    const businessDate = toDateKeyInTz(invoice.created_at, shopTz);
    if (await isBusinessDateClosed(businessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot delete: ${businessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    const linkedReturns = await salesRepository.countReturnsForInvoice(id);
    if (linkedReturns > 0) {
      return res.status(400).json({
        error: `Cannot delete: this sale has ${linkedReturns} return(s) against it. Delete the return(s) first, then delete the sale.`,
      });
    }

    const creditPortion = invoiceCreditPortion(invoice);
    if (creditPortion > 0.001 && invoice.customer_id) {
      const paymentsTotal = await customersRepository.sumCreditPayments(invoice.customer_id);
      if (paymentsTotal > 0.001) {
        const balance = await customerCredit.customerCreditBalance(invoice.customer_id);
        const after = Math.round((balance - creditPortion) * 100) / 100;
        if (after < -0.001) {
          return res.status(400).json({
            error:
              'Cannot delete: reversing this credit sale would leave customer AR negative. Reverse credit collections first.',
          });
        }
      }
    }

    const items = JSON.parse(invoice.items || '[]');
    const batchMode = await stockService.isBatchInventoryEnabled();
    const productIds = [];
    await stockService.transaction(async (ops) => {
      const tx = ops.client;
      const txSalesRepository = createSalesRepository(tx);
      for (const item of items) {
        if (!item.productId || !item.quantity) continue;
        if (batchMode && Array.isArray(item.batchAllocations) && item.batchAllocations.length > 0) {
          await ops.restoreBatchAllocations(item.batchAllocations, item.productId);
        } else if (batchMode) {
          await ops.restoreSaleReturn(item, item.quantity);
        } else {
          const productRow = await tx.products.findUnique({ where: { id: item.productId } });
          const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
          const saleUnit = pickSaleUnit(item, productRow);
          if (pack > 1) {
            const tablets = saleQtyToTablets(item.quantity, saleUnit, pack);
            await ops.restoreTabletsToProduct(item.productId, tablets, pack);
          } else {
            await tx.products.update({
              where: { id: item.productId },
              data: { stock: { increment: item.quantity }, updated_at: nowSqlText() },
            });
          }
        }
        productIds.push(item.productId);
      }
      await txSalesRepository.deleteInvoice(id);
    });

    const uniqueIds = [...new Set(productIds)];
    const products = (await Promise.all(uniqueIds.map((pid) => productsRepository.getById(pid))))
      .filter(Boolean)
      .map((p) => stripProduct(mapProduct(p), req.perms));

    await writeAudit(req, {
      action: 'delete',
      entity: 'invoice',
      entityId: id,
      summary: `Deleted sale ${invoice.invoice_number}`,
      meta: invoiceAuditMeta({
        invoiceNumber: invoice.invoice_number,
        customerName: invoice.customer_name,
        paymentMethod: invoice.payment_method,
        subtotal: invoice.subtotal,
        discount: invoice.discount,
        tax: invoice.tax,
        total: invoice.total,
        profit: invoice.profit,
        notes: invoice.notes,
      }),
    });
    res.json({ message: 'Invoice deleted successfully', products });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== RETURN ROUTES =====================

function formatReturn(row, perms) {
  if (!row) return null;
  const mapped = {
    id: row.id,
    returnNumber: row.return_number,
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    items: JSON.parse(row.items || '[]'),
    subtotal: row.subtotal,
    discount: Number(row.discount) || 0,
    tax: Number(row.tax) || 0,
    total: row.total,
    profitReversed: row.profit_reversed,
    notes: row.notes,
    createdAt: row.created_at,
  };
  return stripReturn(mapped, perms);
}

function ensureSoldLineIds(soldItems) {
  return (soldItems || []).map((item, index) => ({
    ...item,
    lineId: item.lineId || `legacy:${index}:${item.productId || 'x'}`,
  }));
}

/**
 * Returned qty maps: byLineId for new returns, byProductId for legacy rows without lineId.
 * Legacy productId totals are later FIFO-distributed across sold lines of that SKU.
 */
async function getReturnedQtyMaps(invoiceId) {
  const rows = await salesRepository.getReturnsForInvoice(invoiceId);
  return getReturnedQtyMapsFromRows(rows);
}

function getReturnedQtyMapsFromRows(rows) {
  const byLineId = {};
  const byProductId = {};
  for (const row of rows) {
    const items = JSON.parse(row.items || '[]');
    for (const item of items) {
      const qty = Number(item.quantity) || 0;
      if (qty <= 0) continue;
      if (item.lineId) {
        byLineId[item.lineId] = (byLineId[item.lineId] || 0) + qty;
      } else if (item.productId) {
        byProductId[item.productId] = (byProductId[item.productId] || 0) + qty;
      }
    }
  }
  return { byLineId, byProductId };
}

function alreadyReturnedForSoldLine(maps, soldLine, soldItems) {
  const lineIdPart = soldLine.lineId ? Number(maps.byLineId[soldLine.lineId]) || 0 : 0;
  const legacyTotal = Number(maps.byProductId[soldLine.productId]) || 0;
  if (legacyTotal <= 0) return lineIdPart;

  // FIFO-assign legacy (no lineId) returns across same-product lines.
  let remaining = legacyTotal;
  for (const line of soldItems) {
    if (line.productId !== soldLine.productId) continue;
    const explicit = line.lineId ? Number(maps.byLineId[line.lineId]) || 0 : 0;
    const room = Math.max(0, (Number(line.quantity) || 0) - explicit);
    const take = Math.min(remaining, room);
    remaining -= take;
    if (line.lineId === soldLine.lineId) {
      return explicit + take;
    }
  }
  return lineIdPart;
}

/** Flat map keyed by lineId (and productId when unique) for FE / summary. */
async function getReturnedQtyByInvoice(invoiceId, soldItemsRaw) {
  let items = soldItemsRaw;
  if (!items) {
    const inv = await salesRepository.getInvoice(invoiceId);
    items = JSON.parse(inv?.items || '[]');
  }
  const soldItems = ensureSoldLineIds(items);
  const maps = await getReturnedQtyMaps(invoiceId);
  const returned = {};
  for (const line of soldItems) {
    const already = alreadyReturnedForSoldLine(maps, line, soldItems);
    if (line.lineId) returned[line.lineId] = already;
    // Keep productId key when this is the only line for that SKU (legacy FE).
    const same = soldItems.filter((s) => s.productId === line.productId);
    if (same.length === 1) {
      returned[line.productId] = already;
    }
  }
  return returned;
}

function getReturnedQtyFromRows(rows, soldItemsRaw) {
  const soldItems = ensureSoldLineIds(soldItemsRaw || []);
  const maps = getReturnedQtyMapsFromRows(rows);
  const returned = {};
  for (const line of soldItems) {
    const already = alreadyReturnedForSoldLine(maps, line, soldItems);
    if (line.lineId) returned[line.lineId] = already;
    const same = soldItems.filter((s) => s.productId === line.productId);
    if (same.length === 1) returned[line.productId] = already;
  }
  return returned;
}

function resolveSoldLine(soldItems, item) {
  if (item?.lineId) {
    const byId = soldItems.find((s) => s.lineId === item.lineId);
    if (byId) return byId;
  }
  if (item?.lineIndex != null && item.lineIndex !== '') {
    const idx = Number(item.lineIndex);
    if (Number.isInteger(idx) && idx >= 0 && soldItems[idx]) {
      if (item.productId && soldItems[idx].productId !== item.productId) {
        throw new Error(
          `Line ${idx} does not match product "${item.productName || item.productId}"`
        );
      }
      return soldItems[idx];
    }
  }
  const matches = soldItems.filter((s) => s.productId === item.productId);
  if (matches.length === 1) return matches[0];
  if (matches.length === 0) return null;
  throw new Error(
    `Ambiguous return for "${item.productName || item.productId}" — select a specific invoice line`
  );
}

// Returned quantities + return history for an invoice (Sales bill detail)
app.get('/api/returns/invoice/:invoiceId', attachUser, async (req, res) => {
  try {
    if (
      !canAccessPage(req.perms, 'returns') &&
      !canPerformAction(req.perms, 'returns.create') &&
      !canAccessPage(req.perms, 'invoices')
    ) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const invoiceId = req.params.invoiceId;
    const invoice = await salesRepository.getInvoice(invoiceId);
    const soldItems = ensureSoldLineIds(JSON.parse(invoice?.items || '[]'));
    const rows = await salesRepository.getReturnsForInvoice(invoiceId);
    const returns = rows.map((r) => formatReturn(r, req.perms)).filter(Boolean);
    const returned = getReturnedQtyFromRows(rows, soldItems);
    const returnedTotal = Math.round(
      returns.reduce((s, r) => s + (Number(r.total) || 0), 0) * 100
    ) / 100;
    const returnedQty = soldItems.reduce(
      (s, line) => s + (Number(returned[line.lineId]) || 0),
      0
    );
    res.json({
      returned,
      returns,
      summary: {
        count: returns.length,
        returnedQty,
        returnedTotal,
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get returns — array (legacy) or paged { items, total, summary } when paged=1 / limit set with paged
app.get('/api/returns', attachUser, requirePage('returns', 'pos', 'analytics'), async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const invoiceId = String(req.query.invoiceId || '').trim();
    const limitRaw = parseInt(String(req.query.limit || ''), 10);
    const offsetRaw = parseInt(String(req.query.offset || ''), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
    const paged = limit > 0 || String(req.query.paged || '') === '1';

    if (!paged) {
      // Legacy shape for POSContext preload — capped so history can't unbounded-load.
      const UNPAGED_CAP = Math.min(5000, Math.max(1, Number(req.query.limit) || 2000));
      const rows = await salesRepository.listReturns({
        q,
        invoiceId,
        limit: UNPAGED_CAP,
        offset,
      });
      return res.json(rows.map((r) => formatReturn(r, req.perms)));
    }

    const [aggregates, rows] = await Promise.all([
      salesRepository.returnAggregates({ q, invoiceId }),
      salesRepository.listReturns({
        q,
        invoiceId,
        limit: limit || 50,
        offset,
      }),
    ]);
    const items = rows.map((r) => formatReturn(r, req.perms));
    res.json({
      items,
      total: Number(aggregates.count) || 0,
      limit: limit || 50,
      offset,
      summary: {
        count: Number(aggregates.count) || 0,
        refund: Number(aggregates.refund) || 0,
        lines: Number(aggregates.lines) || 0,
      },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create return
app.post('/api/returns', attachUser, requireAction('returns.create'), async (req, res) => {
  try {
    const { invoiceId, items, notes } = req.body;

    if (!invoiceId || !items?.length) {
      return res.status(400).json({ error: 'Invoice and at least one item are required' });
    }

    const shopTzForClose = getShopTimezone();
    const todayBusinessDate = toDateKeyInTz(new Date().toISOString(), shopTzForClose);
    if (await isBusinessDateClosed(todayBusinessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot save: ${todayBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    const invoice = await salesRepository.getInvoice(invoiceId);
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    const soldItems = ensureSoldLineIds(JSON.parse(invoice.items || '[]'));
    const batchMode = await stockService.isBatchInventoryEnabled();
    const id = uuidv4();

    const { created, returnNumber } = await stockService.transaction(async (ops) => {
      const tx = ops.client;
      const txSalesRepository = createSalesRepository(tx);

      // Re-validate returnable qty inside the TX so two concurrent returns
      // cannot both pass the same stale maxReturn check.
      const priorReturnRows = await tx.returns.findMany({ where: { invoice_id: invoiceId } });
      const returnedMaps = getReturnedQtyMapsFromRows(priorReturnRows);
      const returnItems = [];

      for (const item of items) {
        const sold = resolveSoldLine(soldItems, item);
        if (!sold) {
          throw new Error(`Product "${item.productName || item.productId}" was not on this invoice`);
        }

        const qty = Number(item.quantity);
        if (!Number.isFinite(qty) || qty <= 0) {
          throw new Error('Return quantity must be greater than 0');
        }

        const alreadyReturned = alreadyReturnedForSoldLine(returnedMaps, sold, soldItems);
        const maxReturn = (Number(sold.quantity) || 0) - alreadyReturned;
        if (qty > maxReturn) {
          throw new Error(
            `Cannot return ${qty} of "${sold.productName}". Max returnable: ${maxReturn}`
          );
        }
        // Reserve in-maps for subsequent lines in this same request.
        // Move any FIFO-attributed legacy qty into byLineId so it is not
        // double-counted on the next same-SKU line.
        const explicitBefore = sold.lineId ? Number(returnedMaps.byLineId[sold.lineId]) || 0 : 0;
        const legacyPart = Math.max(0, alreadyReturned - explicitBefore);
        if (sold.lineId) {
          returnedMaps.byLineId[sold.lineId] = alreadyReturned + qty;
        }
        if (legacyPart > 0 && sold.productId) {
          returnedMaps.byProductId[sold.productId] = Math.max(
            0,
            (Number(returnedMaps.byProductId[sold.productId]) || 0) - legacyPart
          );
        } else if (!sold.lineId) {
          returnedMaps.byProductId[sold.productId] =
            (returnedMaps.byProductId[sold.productId] || 0) + qty;
        }

        const lineTotal = Math.round(sold.sellingPrice * qty * 100) / 100;
        returnItems.push({
          productId: sold.productId,
          productName: sold.productName,
          lineId: sold.lineId,
          quantity: qty,
          costPrice: sold.costPrice,
          sellingPrice: sold.sellingPrice,
          total: lineTotal,
          saleUnit: sold.saleUnit,
          unitsPerPack: sold.unitsPerPack,
          // Exact restore slices filled below after restoreSaleReturn.
          batchAllocations: undefined,
          _alreadyReturned: alreadyReturned,
          _sold: sold,
        });
      }

      const subtotal = returnItems.reduce((sum, i) => sum + i.total, 0);
      const priorDisc = priorReturnRows.reduce((sum, r) => sum + (Number(r.discount) || 0), 0);
      const discount = prorateBillDiscount(
        invoice.subtotal,
        invoice.discount,
        subtotal,
        priorDisc
      );
      const tax = proportionalReturnTax(invoice, subtotal);
      const total = Math.round((subtotal - discount + tax) * 100) / 100;
      // Per-line profit reversal (matches item-profit report), not a whole-invoice
      // proportional shortcut — a mixed-margin basket returning its low-margin line
      // must not reverse a high-margin share of profit it never actually had.
      const profitReversed = Math.round(
        returnItems.reduce((sum, i) => {
          const rev = invoiceLineNetRevenue(i, invoice);
          const cogs = invoiceLineCogs(i);
          return sum + (rev - cogs);
        }, 0) * 100
      ) / 100;

      const returnNumber = await txSalesRepository.nextReturnNumber();

      for (const item of returnItems) {
        const sold = item._sold;
        const already = item._alreadyReturned || 0;
        if (batchMode && sold) {
          item.batchAllocations = await ops.restoreSaleReturn(sold, item.quantity, already);
        } else {
          const productRow = await tx.products.findUnique({ where: { id: item.productId } });
          const pack = resolveUnitsPerPack(productRow) || Number(sold?.unitsPerPack) || 0;
          const saleUnit = pickSaleUnit(sold || item, productRow);
          if (pack > 1) {
            const tablets = saleQtyToTablets(item.quantity, saleUnit, pack);
            await ops.restoreTabletsToProduct(item.productId, tablets, pack);
          } else {
            await tx.products.update({
              where: { id: item.productId },
              data: { stock: { increment: item.quantity }, updated_at: nowSqlText() },
            });
          }
          item.batchAllocations = [];
        }
        delete item._sold;
        delete item._alreadyReturned;
      }

      const created = await txSalesRepository.createReturn({
        id,
        return_number: returnNumber,
        invoice_id: invoiceId,
        invoice_number: invoice.invoice_number,
        customer_id: invoice.customer_id,
        customer_name: invoice.customer_name,
        items: JSON.stringify(returnItems),
        subtotal,
        discount,
        tax,
        total,
        profit_reversed: profitReversed,
        notes: notes || null,
      });

      return { created, returnNumber };
    });

    await writeAudit(req, {
      action: 'create',
      entity: 'return',
      entityId: id,
      summary: `Return ${returnNumber} for ${invoice.invoice_number}`,
      meta: {
        ...returnAuditMeta({
          returnNumber,
          invoiceNumber: invoice.invoice_number,
          customerName: invoice.customer_name,
          total: created.total,
          itemCount: (() => {
            try {
              return JSON.parse(created.items || '[]').length;
            } catch {
              return undefined;
            }
          })(),
          notes: created.notes,
        }),
        items: linesAuditMeta(
          (() => {
            try {
              return JSON.parse(created.items || '[]');
            } catch {
              return [];
            }
          })()
        ),
      },
    });
    res.status(201).json(formatReturn(created, req.perms));
  } catch (error) {
    const status =
      /not on this invoice|greater than 0|Cannot return|closed business day|Insufficient|Ambiguous return|does not match/i.test(
        error.message
      )
        ? 400
        : 500;
    res.status(status).json({ error: error.message });
  }
});

// Delete return (admin reversal — removes stock again)
app.delete('/api/returns/:id', attachUser, requireAction('returns.delete'), async (req, res) => {
  try {
    const { id } = req.params;
    const row = await salesRepository.getReturn(id);
    if (!row) {
      return res.status(404).json({ error: 'Return not found' });
    }

    const shopTz = getShopTimezone();
    const businessDate = toDateKeyInTz(row.created_at, shopTz);
    if (await isBusinessDateClosed(businessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot delete: ${businessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    const items = JSON.parse(row.items || '[]');
    const batchMode = await stockService.isBatchInventoryEnabled();
    await stockService.transaction(async (ops) => {
      const tx = ops.client;
      const txSalesRepository = createSalesRepository(tx);
      for (const item of items) {
        const productRow = await tx.products.findUnique({ where: { id: item.productId } });
        const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
        const saleUnit = pickSaleUnit(item, productRow);
        const storedAllocs = Array.isArray(item.batchAllocations) ? item.batchAllocations : [];

        if (batchMode && storedAllocs.length > 0) {
          await ops.deductStoredAllocations(storedAllocs, item.productId);
          continue;
        }

        if (pack > 1) {
          const tablets = saleQtyToTablets(item.quantity, saleUnit, pack);
          if (batchMode) {
            try {
              await ops.deductTabletsFefo(item.productId, tablets, pack);
              await ops.syncProductFromBatches(item.productId);
            } catch {
              await ops.deductTabletsFromProduct(productRow, tablets, pack);
            }
          } else {
            await ops.deductTabletsFromProduct(productRow, tablets, pack);
          }
        } else if (batchMode) {
          try {
            await ops.deductFefo(item.productId, item.quantity);
          } catch {
            const result = await tx.products.updateMany({
              where: { id: item.productId, stock: { gte: item.quantity } },
              data: { stock: { decrement: item.quantity }, updated_at: nowSqlText() },
            });
            if (result.count === 0) {
              throw new Error(`Insufficient stock to reverse return for "${item.productName || item.productId}" — stock was reduced elsewhere since this return was made.`);
            }
          }
        } else {
          const result = await tx.products.updateMany({
            where: { id: item.productId, stock: { gte: item.quantity } },
            data: { stock: { decrement: item.quantity }, updated_at: nowSqlText() },
          });
          if (result.count === 0) {
            throw new Error(`Insufficient stock to reverse return for "${item.productName || item.productId}" — stock was reduced elsewhere since this return was made.`);
          }
        }
      }

      await txSalesRepository.deleteReturn(id);
    });

    await writeAudit(req, {
      action: 'delete',
      entity: 'return',
      entityId: id,
      summary: `Deleted return ${row.return_number}`,
      meta: returnAuditMeta({
        returnNumber: row.return_number,
        invoiceNumber: row.invoice_number,
        customerName: row.customer_name,
        total: row.total,
        notes: row.notes,
      }),
    });
    res.json({ message: 'Return deleted successfully' });
  } catch (error) {
    const status = /insufficient stock/i.test(error.message) ? 400 : 500;
    res.status(status).json({ error: error.message });
  }
});

// ===================== SETTINGS ROUTES =====================

// Get invoice settings
app.get('/api/settings/invoice', attachUser, async (req, res) => {
  try {
    let settings = await settingsRepository.getInvoiceSettings();
    if (!settings) {
      const type = resolveSetupShopType(shopTypeMode, DEFAULT_SHOP_TYPE);
      const printSeed = getShopTypePrintSeed(type);
      const seedIdentity = getShopTypeSeedIdentity(type);
      const templateConfig = {
        ...getShopTypeDefaults(type),
        currencySymbol: 'Rs',
        timezone: 'Asia/Karachi',
        thermal: { ...printSeed.thermal },
        a4: { ...printSeed.a4 },
      };
      const id = uuidv4();
      settings = await settingsRepository.createInvoiceSettings({
        id,
        company_name: seedIdentity.companyName,
        address: '',
        phone: '',
        email: '',
        footer_text: seedIdentity.footerText,
        template_config: JSON.stringify(templateConfig),
      });
    }
    let templateConfig = {};
    if (settings.template_config) {
      try {
        templateConfig = JSON.parse(settings.template_config);
      } catch {
        templateConfig = {};
      }
    }
    // Pharmacy/general: heal edition shopType + default footer / thank-you lines.
    const beforeJson = JSON.stringify(templateConfig);
    const beforeFooter = settings.footer_text || '';
    if (shopTypeLocked) enforceEditionShopType(templateConfig, shopTypeMode);
    const effectiveType = shopTypeLocked
      ? shopTypeMode
      : normalizeShopType(templateConfig.shopType);
    upgradeStaleGeneralPrintCopy(templateConfig, effectiveType);
    const footerHealed = resolveEditionFooterText(effectiveType, beforeFooter);
    const tplChanged = JSON.stringify(templateConfig) !== beforeJson;
    const footerChanged = footerHealed !== beforeFooter;
    if (tplChanged || footerChanged) {
      const patch = {};
      if (tplChanged) patch.template_config = JSON.stringify(templateConfig);
      if (footerChanged) patch.footer_text = footerHealed;
      settings = await settingsRepository.updateInvoiceSettings(settings.id, patch);
      await refreshTemplateConfigCache();
      if (settings.template_config) {
        try {
          templateConfig = JSON.parse(settings.template_config);
        } catch {
          /* keep healed object */
        }
      }
    }
    res.json({
      id: settings.id,
      companyName: settings.company_name,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      footerText: settings.footer_text,
      templateConfig: publicTemplateConfig(templateConfig),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Verify manager PIN (expired / missing expiry override at POS)
app.post('/api/auth/verify-manager-pin', attachUser, async (req, res) => {
  try {
    const userId = req.user?.id || 'anon';
    const tpl = await getTemplateConfig();
    const result = attemptManagerPin(tpl, req.body?.pin, userId);
    if (!result.ok) {
      if (result.locked && result.fails) {
        await writeAudit(req, {
          action: 'auth.manager_pin_lock',
          entity: 'auth',
          entityId: userId,
          summary: 'Manager PIN locked after repeated failures',
          meta: { fails: result.fails, lockMs: 5 * 60 * 1000 },
        });
      } else if (result.status === 403) {
        await writeAudit(req, {
          action: 'auth.manager_pin_fail',
          entity: 'auth',
          entityId: userId,
          summary: 'Failed manager PIN verification',
          meta: { fails: result.fails },
        });
      }
      return res.status(result.status).json({ error: result.error });
    }
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update invoice settings
// Fields that belong to the admin-only "Settings" page (shop/tax/day-close/expiry
// behavior), as opposed to the "Templates" page (receipt/print appearance) — a user
// who only has `templates` access must not be able to change these via this shared
// endpoint, even though `requirePage('settings', 'templates')` lets them call it.
const SETTINGS_ONLY_TEMPLATE_FIELDS = [
  'currencySymbol',
  'timezone',
  'shopType',
  'showBatchExpiry',
  'lowStockThreshold',
  'enableDayClose',
  'enableCustomers',
  'enableQuotations',
  'enableSuppliers',
  'enablePurchases',
  'taxEnabled',
  'taxRatePercent',
  'taxLabel',
  'expiryWarnDays',
  'managerPin',
  'clearManagerPin',
];

app.put('/api/settings/invoice/:id', attachUser, requirePage('settings', 'templates'), async (req, res) => {
  try {
    const { id } = req.params;
    const {
      companyName,
      address,
      phone,
      email,
      footerText,
      templateConfig,
    } = sanitizeInvoiceSettingsBody(req.body);

    const beforeRow = await settingsRepository.getInvoiceSettingsById(id);
    let beforeTpl = {};
    if (beforeRow?.template_config) {
      try {
        beforeTpl = JSON.parse(beforeRow.template_config);
      } catch {
        beforeTpl = {};
      }
    }

    const canEditSettings = req.user.role === 'admin' || canAccessPage(req.perms, 'settings');
    if (templateConfig && typeof templateConfig === 'object' && !canEditSettings) {
      for (const field of SETTINGS_ONLY_TEMPLATE_FIELDS) {
        delete templateConfig[field];
      }
    }

    let templateJson;
    if (templateConfig !== undefined) {
      const existingTpl = beforeTpl;
      const sanitized = sanitizeTemplateConfig(templateConfig) || {};
      const merged = applyManagerPinToTemplate(
        { ...existingTpl, ...sanitized },
        canEditSettings
          ? {
              managerPin: templateConfig?.managerPin,
              clearManagerPin: templateConfig?.clearManagerPin,
            }
          : {}
      );
      if (!canEditSettings) {
        for (const field of SETTINGS_ONLY_TEMPLATE_FIELDS) {
          if (Object.prototype.hasOwnProperty.call(existingTpl, field)) {
            merged[field] = existingTpl[field];
          } else {
            delete merged[field];
          }
        }
      }
      enforceEditionShopType(merged, shopTypeMode);
      templateJson = JSON.stringify(merged);
    }

    // Only touch columns actually present in the request — callers like the
    // Settings page send just `{ templateConfig }`, and binding `undefined` for
    // the rest would null out (or fail to bind) the shop's company details.
    // Templates-only users may change print layout — not shop identity / footer.
    const updateData = {};
    if (canEditSettings && companyName !== undefined) {
      updateData.company_name = companyName;
    }
    if (canEditSettings && address !== undefined) {
      updateData.address = address;
    }
    if (canEditSettings && phone !== undefined) {
      updateData.phone = phone;
    }
    if (canEditSettings && email !== undefined) {
      updateData.email = email;
    }
    if (canEditSettings && footerText !== undefined) {
      updateData.footer_text = footerText;
    }
    if (templateJson !== undefined) {
      updateData.template_config = templateJson;
    }

    const settings = await settingsRepository.updateInvoiceSettings(id, updateData);
    await refreshTemplateConfigCache();
    let parsedTemplate = {};
    if (settings.template_config) {
      try {
        parsedTemplate = JSON.parse(settings.template_config);
      } catch {
        parsedTemplate = {};
      }
    }

    const seenFields = new Set();
    const uniqueSettingsChanges = [];
    for (const c of [
      ...collectChanges(
        {
          companyName: beforeRow?.company_name,
          address: beforeRow?.address,
          phone: beforeRow?.phone,
          email: beforeRow?.email,
          footerText: beforeRow?.footer_text,
        },
        {
          companyName: settings.company_name,
          address: settings.address,
          phone: settings.phone,
          email: settings.email,
          footerText: settings.footer_text,
        }
      ),
      ...collectNestedChanges(beforeTpl, parsedTemplate),
    ]) {
      if (seenFields.has(c.field)) continue;
      seenFields.add(c.field);
      uniqueSettingsChanges.push(c);
    }
    const beforePin = Boolean(beforeTpl.managerPinHash || beforeTpl.hasManagerPin);
    const afterPin = Boolean(parsedTemplate.managerPinHash || parsedTemplate.hasManagerPin);
    if (beforePin !== afterPin) {
      uniqueSettingsChanges.push({
        field: 'managerPin',
        from: beforePin ? '(set)' : null,
        to: afterPin ? '(set)' : null,
      });
    } else if (
      canEditSettings &&
      templateConfig &&
      (templateConfig.managerPin || templateConfig.clearManagerPin)
    ) {
      uniqueSettingsChanges.push({
        field: 'managerPin',
        from: '(set)',
        to: templateConfig.clearManagerPin ? null : '(changed)',
      });
    }

    await writeAudit(req, {
      action: 'update',
      entity: 'invoice_settings',
      entityId: id,
      summary: `Saved invoice settings${changesSummarySuffix(uniqueSettingsChanges)}`,
      meta: withChangesMeta(undefined, uniqueSettingsChanges, { always: true }),
    });
    res.json({
      id: settings.id,
      companyName: settings.company_name,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      footerText: settings.footer_text,
      templateConfig: publicTemplateConfig(parsedTemplate),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function resolveStoredLogoUrl(stored, dataDir) {
  if (!stored) return null;
  if (stored === UPLOADED_LOGO_URL || String(stored).startsWith(`${UPLOADED_LOGO_URL}?`)) {
    return findLogoFile(dataDir) ? UPLOADED_LOGO_URL : null;
  }
  return stored;
}

// Get about settings
app.get('/api/settings/about', attachUser, async (req, res) => {
  try {
    const settings = await settingsRepository.getAboutSettings();
    res.json({
      id: settings.id,
      logoUrl: resolveStoredLogoUrl(settings.logo_url, dataDir),
      companyDescription: settings.company_description,
      additionalInfo: settings.additional_info,
      developerFooterHtml: settings.developer_footer_html
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update about settings
app.put('/api/settings/about/:id', attachUser, requirePage('settings', 'templates'), async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await settingsRepository.getAboutSettingsById(id);
    if (!existing) {
      return res.status(404).json({ error: 'About settings not found' });
    }

    const sanitizedBody = sanitizeAboutSettingsBody(req.body || {});
    let logoUrl = existing.logo_url;
    if (Object.prototype.hasOwnProperty.call(req.body || {}, 'logoUrl')) {
      logoUrl = sanitizedBody.logoUrl ?? null;
      if (logoUrl !== UPLOADED_LOGO_URL) {
        deleteLogoFile(dataDir);
      }
    }
    const companyDescription = Object.prototype.hasOwnProperty.call(req.body || {}, 'companyDescription')
      ? req.body.companyDescription
      : existing.company_description;
    const additionalInfo = Object.prototype.hasOwnProperty.call(req.body || {}, 'additionalInfo')
      ? req.body.additionalInfo
      : existing.additional_info;
    const developerFooterHtml = Object.prototype.hasOwnProperty.call(req.body || {}, 'developerFooterHtml')
      ? req.body.developerFooterHtml
      : existing.developer_footer_html;

    const settings = await settingsRepository.updateAboutSettings(id, {
      logo_url: logoUrl ?? null,
      company_description: companyDescription ?? null,
      additional_info: additionalInfo ?? null,
      developer_footer_html: developerFooterHtml ?? null,
    });
    await writeAudit(req, {
      action: 'update',
      entity: 'about_settings',
      entityId: id,
      summary: 'Saved about settings',
    });
    res.json({
      id: settings.id,
      logoUrl: resolveStoredLogoUrl(settings.logo_url, dataDir),
      companyDescription: settings.company_description,
      additionalInfo: settings.additional_info,
      developerFooterHtml: settings.developer_footer_html
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Shop logo file (uploaded PNG/JPG)
app.get('/api/settings/about/logo', attachUser, (req, res) => {
  try {
    const logo = readLogoFile(dataDir);
    if (!logo) {
      return res.status(404).json({ error: 'No logo uploaded' });
    }
    res.setHeader('Content-Type', logo.mime);
    res.setHeader('Cache-Control', 'private, max-age=60');
    res.send(logo.buffer);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/settings/about/logo', attachUser, requirePage('settings', 'templates'), async (req, res) => {
  try {
    const { buffer, mime } = parseLogoUploadBody(req.body || {});
    saveLogoFile(dataDir, buffer, mime);
    const settings = await settingsRepository.getAboutSettings();
    if (!settings) {
      return res.status(404).json({ error: 'About settings not found' });
    }
    await settingsRepository.updateAboutSettings(settings.id, {
      logo_url: UPLOADED_LOGO_URL,
    });
    await writeAudit(req, {
      action: 'update',
      entity: 'about_settings',
      entityId: settings.id,
      summary: 'Uploaded shop logo',
    });
    res.json({ logoUrl: UPLOADED_LOGO_URL });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.delete('/api/settings/about/logo', attachUser, requirePage('settings', 'templates'), async (req, res) => {
  try {
    deleteLogoFile(dataDir);
    const settings = await settingsRepository.getAboutSettings();
    if (settings) {
      const stored = settings.logo_url;
      if (stored === UPLOADED_LOGO_URL || String(stored || '').startsWith(`${UPLOADED_LOGO_URL}?`)) {
        await settingsRepository.updateAboutSettings(settings.id, {
          logo_url: null,
        });
      }
    }
    await writeAudit(req, {
      action: 'update',
      entity: 'about_settings',
      entityId: settings?.id,
      summary: 'Removed shop logo',
    });
    res.json({ logoUrl: null });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== CREDIT LEDGER =====================

function mapCreditPayment(row) {
  return {
    id: row.id,
    paymentNumber: row.payment_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    amount: row.amount,
    method: row.method || 'cash',
    notes: row.notes || undefined,
    createdAt: row.created_at,
  };
}

/** YYYY-MM-DD in a given IANA timezone */
function toDateKeyInTz(dateInput, timeZone = 'Asia/Karachi') {
  return toDateKeyInTzShared(dateInput, timeZone);
}

app.get('/api/credit/balances', attachUser, requirePage('credit'), async (req, res) => {
  try {
    const customers = await customersRepository.listOrderedByName();
    const rows = (
      await Promise.all(
        customers.map(async (c) => {
          const opening = Number(c.opening_balance) || 0;
          const creditSales = await customerCredit.customerCreditSales(c.id);
          const creditReturns = await customerCredit.customerCreditReturns(c.id);
          const payments = await customersRepository.sumCreditPayments(c.id);
          const balance = Math.round((opening + creditSales - creditReturns - payments) * 100) / 100;
          return {
            customerId: c.id,
            customerName: c.name,
            phone: c.phone,
            openingBalance: opening,
            creditSales,
            creditReturns,
            payments,
            balance,
          };
        })
      )
    )
      .filter(
        (r) =>
          r.creditSales > 0 ||
          r.payments > 0 ||
          r.openingBalance > 0 ||
          Math.abs(r.balance) > 0.001
      )
      .sort((a, b) => b.balance - a.balance || a.customerName.localeCompare(b.customerName));

    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/credit/ledger/:customerId', attachUser, requirePage('credit'), async (req, res) => {
  try {
    const { customerId } = req.params;
    const customer = await customersRepository.getById(customerId);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const invoices = (await customersRepository.listInvoicesForCustomer(customerId, { order: 'asc' }))
      .filter((inv) => invoiceCreditPortion(inv) > 0);

    const returns = await customersRepository.listCreditReturnRows(customerId);
    const payments = await customersRepository.listCreditPayments(customerId);

    /** @type {{ id: string, type: string, ref: string, description: string, debit: number, credit: number, createdAt: string, paymentId?: string }[]} */
    const entries = [];

    const opening = Number(customer.opening_balance) || 0;
    if (opening > 0) {
      entries.push({
        id: `open-${customer.id}`,
        type: 'opening',
        ref: 'OPEN',
        description: 'Opening balance',
        debit: opening,
        credit: 0,
        createdAt: customer.created_at || '1970-01-01',
      });
    }

    for (const inv of invoices) {
      const credit = invoiceCreditPortion(inv);
      const isMixed = (inv.payment_method || '') === 'mixed';
      entries.push({
        id: `inv-${inv.id}`,
        type: 'sale',
        ref: inv.invoice_number,
        description: isMixed ? 'Mixed sale (credit portion)' : 'Credit sale',
        debit: credit,
        credit: 0,
        createdAt: inv.created_at,
      });
    }
    for (const ret of returns) {
      const credit = invoiceCreditPortion(ret);
      const invTotal = Number(ret.invoice_total) || 0;
      if (credit <= 0 || invTotal <= 0) continue;
      const gross = saleReturnGross(null, {
        subtotal: ret.return_subtotal ?? ret.subtotal,
        discount: ret.return_discount ?? ret.discount,
        tax: ret.return_tax ?? ret.tax,
        total: ret.return_total ?? ret.total,
        invoice_id: ret.invoice_id,
        invoice_subtotal: ret.invoice_subtotal,
        invoice_discount: ret.invoice_discount,
        invoice_tax: ret.invoice_tax,
      });
      const creditRefund = Math.round(gross * Math.min(1, credit / invTotal) * 100) / 100;
      if (creditRefund <= 0) continue;
      entries.push({
        id: `ret-${ret.id || ret.return_id}`,
        type: 'return',
        ref: ret.return_number,
        description: 'Sale return (credit)',
        debit: 0,
        credit: creditRefund,
        createdAt: ret.created_at,
      });
    }
    for (const pay of payments) {
      entries.push({
        id: `pay-${pay.id}`,
        type: 'payment',
        ref: pay.payment_number,
        description: `Payment (${pay.method || 'cash'})`,
        debit: 0,
        credit: pay.amount,
        createdAt: pay.created_at,
        paymentId: pay.id,
      });
    }

    entries.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

    let running = 0;
    const withBalance = entries.map((e) => {
      running += e.debit - e.credit;
      return { ...e, balance: Math.round(running * 100) / 100 };
    });

    res.json({
      customerId: customer.id,
      customerName: customer.name,
      phone: customer.phone,
      openingBalance: opening,
      balance: await customerCredit.customerCreditBalance(customerId),
      entries: withBalance,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/credit/payments', attachUser, requireAction('credit.pay'), async (req, res) => {
  try {
    const { customerId, amount, method, notes } = req.body;
    if (!customerId) return res.status(400).json({ error: 'Customer required' });

    const shopTzForClose = getShopTimezone();
    const todayBusinessDate = toDateKeyInTz(new Date().toISOString(), shopTzForClose);
    if (await isBusinessDateClosed(todayBusinessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot save: ${todayBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    const customer = await customersRepository.getById(customerId);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const payAmount = Number(amount);
    if (!payAmount || payAmount <= 0) {
      return res.status(400).json({ error: 'Amount must be greater than zero' });
    }

    const id = uuidv4();
    const payMethod = normalizeCreditPayMethod(method);
    let paymentNumber;
    // Re-check the balance inside the same transaction as the insert so two
    // near-simultaneous payment requests can't both pass the same stale balance check.
    const payment = await customersRepository.transaction(async (tx) => {
      const txRepo = createCustomersRepository(tx);
      const txCredit = createCustomerCreditService(txRepo);
      const balance = await txCredit.customerCreditBalance(customerId);
      if (!(balance > 0.001)) {
        throw new Error('No outstanding credit balance to collect');
      }
      if (payAmount > balance + 0.001) {
        throw new Error(`Payment exceeds balance (${balance.toFixed(2)})`);
      }
      paymentNumber = await txRepo.nextCreditPaymentNumber('CRP');
      return txRepo.createCreditPayment({
        id,
        payment_number: paymentNumber,
        customer_id: customerId,
        customer_name: customer.name,
        amount: Math.round(payAmount * 100) / 100,
        method: payMethod,
        notes: notes?.trim() || null,
      });
    });

    await writeAudit(req, {
      action: 'create',
      entity: 'credit_payment',
      entityId: id,
      summary: `Credit payment ${paymentNumber} for ${customer.name}: ${payAmount} (${payMethod})`,
      meta: paymentAuditMeta({
        paymentNumber,
        partyName: customer.name,
        amount: payAmount,
        method: payMethod,
      }),
    });
    res.status(201).json(mapCreditPayment(payment));
  } catch (error) {
    const status = /balance|outstanding|closed business day/i.test(error.message) ? 400 : 500;
    res.status(status).json({ error: error.message });
  }
});

app.delete('/api/credit/payments/:id', attachUser, requireAction('credit.deletePayment'), async (req, res) => {
  try {
    const existing = await customersRepository.getCreditPayment(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Payment not found' });

    const shopTz = getShopTimezone();
    const businessDate = toDateKeyInTz(existing.created_at, shopTz);
    if (await isBusinessDateClosed(businessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot delete: ${businessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    await customersRepository.deleteCreditPayment(req.params.id);
    await writeAudit(req, {
      action: 'delete',
      entity: 'credit_payment',
      entityId: req.params.id,
      summary: `Deleted credit payment ${existing.payment_number}`,
      meta: paymentAuditMeta({
        paymentNumber: existing.payment_number,
        partyName: existing.customer_name,
        amount: existing.amount,
        method: existing.method,
      }),
    });
    res.json({ message: 'Credit payment deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== DAY CLOSE =====================

function mapDayClose(row) {
  let summary = {};
  try {
    summary = JSON.parse(row.summary || '{}');
  } catch {
    summary = {};
  }
  return {
    id: row.id,
    businessDate: row.business_date,
    summary,
    openingCash: row.opening_cash || 0,
    closingCash: row.closing_cash || 0,
    notes: row.notes || undefined,
    closedBy: row.closed_by || undefined,
    closedAt: row.closed_at,
  };
}

async function buildDaySummary(businessDate, timeZone = 'Asia/Karachi') {
  const { startSql, endSql } = shopRangeUtcSql(businessDate, businessDate, timeZone);
  const {
    invoices,
    returns,
    purchases,
    creditPayments,
    supplierPayments,
    expenses,
  } = await salesRepository.loadDaySummaryRows({ startSql, endSql });

  const dayInvoices = invoices;
  const dayReturns = returns;
  const dayPurchases = purchases;
  const dayCreditPay = creditPayments;
  const daySupplierPay = supplierPayments;
  const dayExpenses = expenses.filter(
    (e) => (e.expense_date || toDateKeyInTz(e.created_at, timeZone)) === businessDate
  );

  const byPayment = {
    cash: 0,
    card: 0,
    credit: 0,
    bank: 0,
    cheque: 0,
    jazzcash: 0,
    easypaisa: 0,
    mixed: 0,
  };
  let salesTotal = 0;
  let profitTotal = 0;
  let discountsTotal = 0;
  let mixedCount = 0;
  for (const inv of dayInvoices) {
    const split = invoicePaymentSplit(inv);
    byPayment.cash += split.cash;
    byPayment.card += split.card;
    byPayment.credit += split.credit;
    byPayment.bank += split.bank;
    byPayment.cheque += split.cheque;
    byPayment.jazzcash += split.jazzcash;
    byPayment.easypaisa += split.easypaisa;
    if ((inv.payment_method || '') === 'mixed') {
      byPayment.mixed += inv.total || 0;
      mixedCount += 1;
    }
    salesTotal += inv.total || 0;
    profitTotal += inv.profit || 0;
    discountsTotal += Number(inv.discount) || 0;
  }

  let profitReversedTotal = 0;
  const returnsTotal = dayReturns.reduce((s, r) => {
    profitReversedTotal += Number(r.profit_reversed) || 0;
    return s + saleReturnGross(null, r);
  }, 0);
  profitTotal = Math.round((profitTotal - profitReversedTotal) * 100) / 100;

  // Drawer cash-out from returns = share of original invoice paid in cash (not full credit/card returns)
  const invoiceById = new Map(dayInvoices.map((i) => [i.id, i]));
  let returnsCashTotal = 0;
  for (const ret of dayReturns) {
    const retTotal = saleReturnGross(null, ret);
    if (retTotal <= 0) continue;
    let inv = invoiceById.get(ret.invoice_id);
    if (!inv && ret.invoice_id) {
      inv = await salesRepository.getInvoice(ret.invoice_id);
    }
    if (!inv) {
      // Unknown invoice — assume cash out (fail closed for drawer)
      returnsCashTotal += retTotal;
      continue;
    }
    const split = invoicePaymentSplit(inv);
    const invTotal = split.total || Number(inv.total) || 0;
    if (invTotal <= 0) continue;
    returnsCashTotal += retTotal * Math.min(1, (split.cash || 0) / invTotal);
  }
  returnsCashTotal = Math.round(returnsCashTotal * 100) / 100;

  const purchasesTotal = dayPurchases.reduce((s, p) => s + (p.total || 0), 0);
  let purchaseCashPaid = 0;
  for (const p of dayPurchases) {
    const paid = Number(p.paid_amount) || 0;
    if (!(paid > 0)) continue;
    if (normalizePurchasePayMethod(p.pay_method) !== 'cash') continue;
    const allocated = p.supplier_id
      ? await supplierPayables.allocatedToPurchase(p.id, p.supplier_id)
      : 0;
    purchaseCashPaid += Math.max(0, paid - allocated);
  }
  const creditCollected = dayCreditPay.reduce((s, p) => s + (p.amount || 0), 0);
  const creditCashCollected = dayCreditPay
    .filter((p) => (p.method || 'cash') === 'cash')
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const supplierPaidTotal = daySupplierPay.reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const supplierCashPaid = daySupplierPay
    .filter((p) => (p.method || 'cash') === 'cash')
    .reduce((s, p) => s + (Number(p.amount) || 0), 0);
  const expensesTotal = dayExpenses.reduce((s, e) => s + (e.amount || 0), 0);
  const cashExpenses = dayExpenses
    .filter((e) => (e.method || 'cash') === 'cash')
    .reduce((s, e) => s + (e.amount || 0), 0);
  // Cash in drawer: sales cash + cash credit collections − cash-portion returns − cash expenses − supplier/purchase cash
  const estimatedCash =
    (byPayment.cash || 0) +
    creditCashCollected -
    returnsCashTotal -
    cashExpenses -
    supplierCashPaid -
    purchaseCashPaid;

  return {
    businessDate,
    timeZone,
    invoiceCount: dayInvoices.length,
    salesTotal,
    discountsTotal: Math.round(discountsTotal * 100) / 100,
    profitTotal,
    byPayment,
    mixedCount,
    returnsCount: dayReturns.length,
    returnsTotal,
    returnsCashTotal,
    purchasesCount: dayPurchases.length,
    purchasesTotal,
    purchaseCashPaid,
    creditPaymentsCount: dayCreditPay.length,
    creditCollected,
    creditCashCollected,
    supplierPaymentsCount: daySupplierPay.length,
    supplierPaidTotal,
    supplierCashPaid,
    expensesCount: dayExpenses.length,
    expensesTotal,
    cashExpenses,
    /** Cash sales + cash credit collect − cash returns − cash expenses − supplier/purchase cash out */
    estimatedCash,
  };
}

app.get('/api/day-close/summary', attachUser, requirePage('dayClose'), async (req, res) => {
  try {
    const timeZone =
      typeof req.query.tz === 'string' && req.query.tz.trim()
        ? req.query.tz.trim()
        : getShopTimezone();
    const businessDate =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : toDateKeyInTz(new Date(), timeZone);

    const [summary, closed] = await Promise.all([
      buildDaySummary(businessDate, timeZone),
      salesRepository.getDayCloseByBusinessDate(businessDate),
    ]);
    res.json({
      ...summary,
      closed: closed ? mapDayClose(closed) : null,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/day-closes', attachUser, requirePage('dayClose'), async (req, res) => {
  try {
    const rows = await salesRepository.listDayCloses();
    res.json(rows.map(mapDayClose));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/day-closes/:date', attachUser, async (req, res) => {
  try {
    // Soft-check for money pages that show day-closed banners
    if (
      !canAccessPage(req.perms, 'dayClose') &&
      !canAccessPage(req.perms, 'pos') &&
      !canAccessPage(req.perms, 'purchases') &&
      !canAccessPage(req.perms, 'payables') &&
      !canAccessPage(req.perms, 'credit') &&
      !canAccessPage(req.perms, 'customers') &&
      !canAccessPage(req.perms, 'expenses') &&
      !canAccessPage(req.perms, 'returns') &&
      !canAccessPage(req.perms, 'invoices')
    ) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const row = await salesRepository.getDayCloseByBusinessDate(req.params.date);
    if (!row) return res.json({ closed: false });
    res.json({ closed: true, ...mapDayClose(row) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/day-closes', attachUser, requireAction('dayClose.close'), async (req, res) => {
  try {
    // Always freeze the day on the shop's configured timezone — never trust client TZ.
    const timeZone = getShopTimezone();
    const businessDate =
      typeof req.body.businessDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.businessDate)
        ? req.body.businessDate
        : toDateKeyInTz(new Date(), timeZone);

    const shopToday = toDateKeyInTz(new Date(), timeZone);
    if (businessDate > shopToday) {
      return res.status(400).json({
        error: `Cannot close a future business date (${businessDate}) — shop's current date is ${shopToday}`,
      });
    }

    const existing = await salesRepository.getDayCloseByBusinessDate(businessDate);
    if (existing) {
      return res.status(400).json({ error: `Day ${businessDate} is already closed` });
    }

    const summary = await buildDaySummary(businessDate, timeZone);
    const openingCash = Math.max(0, Number(req.body.openingCash) || 0);
    const countedProvided =
      req.body.closingCash !== undefined && req.body.closingCash !== null && req.body.closingCash !== '';
    if (countedProvided && Number(req.body.closingCash) < 0) {
      return res.status(400).json({ error: 'Closing cash cannot be negative' });
    }
    const closingCash = countedProvided
      ? Math.max(0, Number(req.body.closingCash))
      : openingCash + (summary.estimatedCash || 0);
    const notes = req.body.notes?.trim() || null;
    const closedBy = req.user?.full_name || req.user?.email || req.user?.id || 'user';

    const id = uuidv4();
    let created;
    try {
      created = await salesRepository.createDayClose({
        id,
        business_date: businessDate,
        summary: JSON.stringify(summary),
        opening_cash: openingCash,
        closing_cash: closingCash,
        notes,
        closed_by: closedBy,
      });
    } catch (err) {
      if (err?.code === 'P2002' || String(err?.message || '').includes('UNIQUE')) {
        return res.status(400).json({ error: `Day ${businessDate} is already closed` });
      }
      throw err;
    }

    await writeAudit(req, {
      action: 'create',
      entity: 'day_close',
      entityId: id,
      summary: `Closed day ${businessDate} · sales ${summary.salesTotal || 0} · cash ${closingCash}`,
      meta: buildDayCloseAuditMeta({
        businessDate,
        openingCash,
        closingCash,
        notes,
        closedBy,
        summary,
      }),
    });
    res.status(201).json(mapDayClose(created));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/day-closes/:id', attachUser, requireAction('dayClose.reopen'), async (req, res) => {
  try {
    const existing = await salesRepository.getDayCloseById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Day close not found' });
    let priorSummary = {};
    try {
      priorSummary = JSON.parse(existing.summary || '{}');
    } catch {
      priorSummary = {};
    }
    await salesRepository.deleteDayClose(req.params.id);
    await writeAudit(req, {
      action: 'delete',
      entity: 'day_close',
      entityId: req.params.id,
      summary: `Reopened day ${existing.business_date}`,
      meta: buildDayCloseAuditMeta({
        businessDate: existing.business_date,
        openingCash: existing.opening_cash,
        closingCash: existing.closing_cash,
        notes: existing.notes,
        closedBy: existing.closed_by,
        summary: priorSummary,
      }),
    });
    res.json({ message: 'Day reopened' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function mapHeldBill(row) {
  let items = [];
  let discountInput = null;
  let discountMode = null;
  try {
    const parsed = JSON.parse(row.items || '[]');
    if (Array.isArray(parsed)) {
      items = parsed;
    } else if (parsed && Array.isArray(parsed.lines)) {
      items = parsed.lines;
      if (parsed.discountInput != null && Number.isFinite(Number(parsed.discountInput))) {
        discountInput = Number(parsed.discountInput);
      }
      if (parsed.discountMode === 'percent' || parsed.discountMode === 'amount') {
        discountMode = parsed.discountMode;
      }
    }
  } catch {
    items = [];
  }
  return {
    id: row.id,
    label: row.label || undefined,
    customerId: row.customer_id || 'walk-in',
    customerName: row.customer_name || 'Walk-in Customer',
    items,
    discount: Number(row.discount) || 0,
    discountInput: discountInput == null ? undefined : discountInput,
    discountMode: discountMode || undefined,
    priceMode: row.price_mode === 'wholesale' ? 'wholesale' : 'retail',
    subtotal: Number(row.subtotal) || 0,
    salesman: row.salesman || undefined,
    heldAt: row.held_at,
  };
}

// Held / parked POS bills
app.get('/api/held-bills', attachUser, requirePage('pos'), async (req, res) => {
  try {
    const isAdminUser = req.user?.role === 'admin';
    const rows = await heldBillsRepository.listForUser({
      userId: req.user.id,
      isAdmin: isAdminUser,
    });
    res.json(rows.map(mapHeldBill));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/held-bills', attachUser, requirePage('pos'), async (req, res) => {
  try {
    const {
      customerId,
      customerName,
      items,
      discount,
      discountInput,
      discountMode: bodyDiscountMode,
      priceMode,
      subtotal,
      label,
      salesman,
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Held bill requires at least one item' });
    }

    const id = uuidv4();
    const heldAt = new Date().toISOString();
    const mode = priceMode === 'wholesale' ? 'wholesale' : 'retail';
    const inputMode = bodyDiscountMode === 'percent' ? 'percent' : bodyDiscountMode === 'amount' ? 'amount' : null;
    const inputNum =
      discountInput != null && Number.isFinite(Number(discountInput))
        ? Math.max(0, Number(discountInput))
        : null;
    const itemsPayload = JSON.stringify({
      v: 2,
      lines: items,
      ...(inputNum != null ? { discountInput: inputNum } : {}),
      ...(inputMode ? { discountMode: inputMode } : {}),
    });

    await heldBillsRepository.create({
      id,
      label: typeof label === 'string' && label.trim() ? label.trim() : null,
      customer_id: customerId && customerId !== 'walk-in' ? customerId : null,
      customer_name: customerName || 'Walk-in Customer',
      items: itemsPayload,
      discount: Math.max(0, Number(discount) || 0),
      price_mode: mode,
      subtotal: Math.max(0, Number(subtotal) || 0),
      salesman: typeof salesman === 'string' ? salesman.trim() : '',
      held_at: heldAt,
      created_by: req.user?.id || null,
    });

    const row = await heldBillsRepository.getById(id);
    res.status(201).json(mapHeldBill(row));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch('/api/held-bills/:id', attachUser, requirePage('pos'), async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await heldBillsRepository.getById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Held bill not found' });
    }
    const isOwner = existing.created_by && existing.created_by === req.user?.id;
    const isAdminUser = req.user?.role === 'admin';
    if (!isOwner && !isAdminUser) {
      return res.status(403).json({ error: 'You can only rename held bills you created' });
    }

    const label =
      typeof req.body.label === 'string'
        ? req.body.label.trim() || null
        : existing.label;

    await heldBillsRepository.updateLabel(id, label);
    const row = await heldBillsRepository.getById(id);
    res.json(mapHeldBill(row));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/held-bills/:id', attachUser, requirePage('pos'), async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await heldBillsRepository.getById(id);
    if (!existing) {
      return res.status(404).json({ error: 'Held bill not found' });
    }
    const isOwner = existing.created_by && existing.created_by === req.user?.id;
    const isAdminUser = req.user?.role === 'admin';
    if (!isOwner && !isAdminUser) {
      return res.status(403).json({ error: 'You can only delete held bills you created' });
    }
    await heldBillsRepository.delete(id);
    res.json({ message: 'Held bill deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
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

// Health check
app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

// App & database version (desktop updates / support)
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
