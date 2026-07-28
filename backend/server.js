import express from 'express';
import cors from 'cors';
import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import fs from 'fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'url';
import { runMigrations, CURRENT_SCHEMA_VERSION } from './migrate.js';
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
  supplierPayableBalance as calcSupplierDue,
  allocatedToPurchase,
  purchasePayStatus,
  supplierHasLedgerActivity,
  linePurchaseAmount,
  normalizePurchasePayMethod,
} from './supplierPayables.js';
import {
  invoicePaymentSplit,
  invoiceCreditPortion,
  customerCreditBalance as calcCustomerCreditBalance,
  customerCreditSales,
  customerCreditReturns,
  oldestCreditInvoiceAt,
  normalizeCreditPayMethod,
  customerHasLedgerActivity,
} from './customerCredit.js';
import { phoneAlreadyTaken, nextPrefixedNumber } from './phoneNormalize.js';
import {
  readShopTimezone,
  shopRangeUtcSql,
  shopRangeWhereSql,
  toDateKeyInTz as toDateKeyInTzShared,
  inShopDateRange,
  resolveReportTz,
} from './dateKey.js';
import { proportionalReturnTax, invoiceLineCogs, invoiceLineNetRevenue, prorateBillDiscount, saleReturnGross } from './reportHelpers.js';
import {
  resolveUnitsPerPack,
  isLooseCapableProduct,
  saleQtyToTablets,
  productTabletsAvailable,
  deductTabletsFefo,
  deductTabletsFromBatch,
  deductTabletsFromProduct,
  restoreTabletsToProduct,
  pickSaleUnit,
} from './looseStock.js';
import { writeAudit } from './audit.js';
import {
  deleteLogoFile,
  findLogoFile,
  parseLogoUploadBody,
  readLogoFile,
  saveLogoFile,
  UPLOADED_LOGO_URL,
} from './logoStorage.js';
import { sanitizeInvoiceSettingsBody, sanitizeAboutSettingsBody, sanitizeTemplateConfig } from './printLimits.js';
import { getShopTypeDefaults, normalizeShopType, DEFAULT_SHOP_TYPE } from './shopType.js';
import { isExpiredProduct, expiryBlockMessage, expiryMissingBlockMessage, isMissingExpiry } from './expiry.js';
import {
  isBatchInventoryEnabled,
  addBatchStock,
  reduceBatchStock,
  deductFefo,
  deductFromBatch,
  restoreBatchAllocations,
  validateFefoSaleItem,
  upsertProductOpeningBatch,
  getProductBatches,
  getFefoHeadBatch,
  getSellableHeadBatch,
  syncProductFromBatches,
  readTemplateConfig,
  restoreSaleReturn,
  deductStoredAllocations,
  applyStockDeltaBatchMode,
  hasInStockBatches,
  pruneEmptyBatches,
} from './batchInventory.js';
import { getDefaultReorderLevel } from './stockAlerts.js';
import {
  normalizeImei,
  normalizeModelKey,
  parseCompatibleModels,
  stringifyCompatibleModels,
  listProductUnits,
  addProductUnit,
  deleteProductUnit,
  sellProductUnit,
  findUnitByImei,
  syncProductStockFromUnits,
  listDistinctModelKeys,
  restoreProductUnit,
  countInStockUnits,
} from './productUnits.js';
import {
  attemptManagerPin,
  initManagerPinLockPersist,
  publicTemplateConfig,
  applyManagerPinToTemplate,
} from './managerPin.js';
import { validateSaleItemExpiry, describeExpiryOverrideItem } from './saleExpiry.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;
/** Loopback only — desktop POS backend must not listen on LAN. */
const HOST = process.env.HOST || '127.0.0.1';
const APP_VERSION = process.env.APP_VERSION || '1.0.0';
/** 1 admin + up to 4 cashiers */
const MAX_USERS = 5;
const MAX_CASHIERS = 4;

// Middleware
app.use(cors());
app.use(express.json({ limit: '100mb' }));
app.use(express.urlencoded({ extended: false, limit: '100mb' }));

// User data outside app folder (desktop updates won't overwrite shop DB)
const dataDir = process.env.POS_DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });
initManagerPinLockPersist(dataDir);

// Desktop: block /api/* until Electron writes a valid HMAC license-gate.json
app.use('/api', createLicenseMiddleware(dataDir));

// Initialize SQLite database
const dbPath = path.join(dataDir, 'pos.db');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

function initializeDatabase() {
  runMigrations(db, dbPath);
  console.log('Database ready:', dbPath);
}

const { attachUser, requireAdmin, requirePage, requireAction, requireSelfOrAdmin } =
  createAuthMiddleware(db);

// Whether the shop's business day (by shop-local calendar date, e.g. "2026-07-21") has
// already been closed via Day Close. Used to warn/gate destructive edits (delete) against
// a record's *own* date, not just "today" (matches the FE's useDayClosedStatus intent, but
// enforced server-side and against the record's actual date rather than the current date).
// Honors Settings.enableDayClose — when false, day_closes rows are ignored (UI hides Day Close).
function isDayCloseEnforced() {
  return getMergedTemplateConfig().enableDayClose !== false;
}

function isBusinessDateClosed(dateKey) {
  if (!dateKey || !isDayCloseEnforced()) return false;
  return !!db.prepare('SELECT id FROM day_closes WHERE business_date = ?').get(dateKey);
}

// Resolves the caller from the session token without failing the request if absent/invalid.
// Used by routes (like register) that must stay reachable before any admin exists (first-run
// bootstrap) but must otherwise require an authenticated admin.
function tryGetCallerUser(req) {
  const token = extractSessionToken(req);
  if (!token) return null;
  const session = db.prepare('SELECT * FROM sessions WHERE id = ?').get(token);
  if (!session) return null;
  const valid = db.prepare(`SELECT datetime(?) > datetime('now') AS ok`).get(session.expires_at);
  if (!valid?.ok) return null;
  return db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id) || null;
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
const SESSION_TTL_DAYS = 30;

function purgeExpiredSessions() {
  try {
    db.prepare(`DELETE FROM sessions WHERE datetime(expires_at) <= datetime('now')`).run();
  } catch {
    /* table may not exist yet during early boot */
  }
}

function createSession(userId) {
  purgeExpiredSessions();
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    `INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)`
  ).run(token, userId, expiresAt);
  const row = db.prepare('SELECT created_at FROM sessions WHERE id = ?').get(token);
  return { token, expiresAt, createdAt: row?.created_at || new Date().toISOString() };
}

function revokeUserSessions(userId, exceptToken = null) {
  if (exceptToken) {
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, exceptToken);
  } else {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}

// ===================== AUTH ROUTES =====================

// Check if admin exists
app.get('/api/auth/admin-exists', (req, res) => {
  try {
    const result = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get();
    res.json({ adminExists: result.count > 0 });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Login
app.post('/api/auth/login', (req, res) => {
  try {
    const { email, password } = req.body;

    const user = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(String(email || ''));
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
      db.prepare(
        "UPDATE users SET password_hash = ?, password_salt = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(hash, salt, user.id);
      user.password_hash = hash;
      user.password_salt = salt;
    }

    const session = createSession(user.id);
    writeAudit(db, { user }, {
      action: 'login',
      entity: 'session',
      entityId: user.id,
      summary: `Login ${user.email}`,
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
app.post('/api/auth/register', (req, res) => {
  try {
    const { email, password, fullName, role: rawRole = 'cashier' } = req.body;
    const role = normalizeRole(rawRole);

    const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get();
    if (userCount.count >= MAX_USERS) {
      return res.status(400).json({
        error: `Maximum ${MAX_USERS} users allowed (1 admin + ${MAX_CASHIERS} cashiers)`,
      });
    }

    // Once any account exists, this is no longer the first-run bootstrap — only an
    // authenticated admin may create further accounts (cashiers or otherwise).
    if (userCount.count > 0) {
      const caller = tryGetCallerUser(req);
      if (!caller || caller.role !== 'admin') {
        return res.status(403).json({ error: 'Admin access required to create accounts' });
      }
    }

    if (role === 'admin') {
      const adminCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get();
      if (adminCount.count > 0) {
        return res.status(400).json({ error: 'Admin account already exists' });
      }
    }

    if (role === 'cashier') {
      const adminExists = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get();
      if (adminExists.count === 0) {
        return res.status(400).json({ error: 'Create admin account first' });
      }
      const cashierCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'cashier'").get();
      if (cashierCount.count >= MAX_CASHIERS) {
        return res.status(400).json({
          error: `Maximum ${MAX_CASHIERS} cashier accounts allowed`,
        });
      }
    }

    const existingUser = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(String(email || ''));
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

    db.prepare(
      'INSERT INTO users (id, email, password_hash, password_salt, full_name, role) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, mail, passwordHash, passwordSalt, name, role);

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    // Only issue a session when bootstrapping the first account (caller signs in as that user).
    // Admin-created cashiers must not get an unused live session token.
    const isBootstrap = userCount.count === 0;
    writeAudit(db, { user: created }, {
      action: 'create',
      entity: 'user',
      entityId: id,
      summary: `Created user ${mail} (${role})`,
    });
    if (isBootstrap) {
      const session = createSession(id);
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
app.post('/api/auth/setup', (req, res) => {
  try {
    const adminCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get();
    if (adminCount.count > 0) {
      return res.status(400).json({ error: 'Setup already completed. Sign in instead.' });
    }

    const {
      email,
      password,
      fullName,
      companyName,
      phone = '',
      address = '',
      currencySymbol = 'Rs',
      timezone = 'Asia/Karachi',
      shopType = DEFAULT_SHOP_TYPE,
    } = req.body || {};

    if (!email || !password || !fullName) {
      return res.status(400).json({ error: 'Name, email and password are required' });
    }
    if (String(password).length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    const shopName = String(companyName || '').trim();
    if (!shopName) {
      return res.status(400).json({ error: 'Shop name is required' });
    }

    const existingUser = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(String(email || ''));
    if (existingUser) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    const id = uuidv4();
    const { hash: passwordHash, salt: passwordSalt } = hashPassword(password);

    db.transaction(() => {
      db.prepare(
        'INSERT INTO users (id, email, password_hash, password_salt, full_name, role) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(id, email, passwordHash, passwordSalt, fullName, 'admin');

      const settings = db.prepare('SELECT * FROM invoice_settings LIMIT 1').get();
      let templateConfig = {};
      if (settings?.template_config) {
        try {
          templateConfig = JSON.parse(settings.template_config);
        } catch {
          templateConfig = {};
        }
      }
      const type = normalizeShopType(shopType);
      const typeDefaults = getShopTypeDefaults(type);
      templateConfig = {
        ...templateConfig,
        ...typeDefaults,
        currencySymbol: String(currencySymbol || 'Rs').trim() || 'Rs',
        timezone: String(timezone || 'Asia/Karachi').trim() || 'Asia/Karachi',
      };
      const templateJson = JSON.stringify(templateConfig);

      if (settings) {
        db.prepare(
          `UPDATE invoice_settings SET company_name = ?, address = ?, phone = ?, footer_text = ?,
           template_config = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(
          shopName,
          String(address || ''),
          String(phone || ''),
          'Thank you for your business!',
          templateJson,
          settings.id
        );
      }
    })();

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    const session = createSession(id);
    writeAudit(db, { user: created }, {
      action: 'create',
      entity: 'user',
      entityId: id,
      summary: `First-run setup: admin ${email}`,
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
app.post('/api/auth/logout', attachUser, (req, res) => {
  try {
    if (req.sessionToken) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(req.sessionToken);
    }
    res.json({ message: 'Logged out' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update password
app.put('/api/auth/password/:userId', attachUser, requireSelfOrAdmin('userId'), (req, res) => {
  try {
    const { userId } = req.params;
    const { currentPassword, newPassword } = req.body;

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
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
    db.prepare(
      "UPDATE users SET password_hash = ?, password_salt = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(passwordHash, passwordSalt, userId);

    // Drop other devices' sessions; keep this request's session valid
    revokeUserSessions(userId, req.sessionToken || null);

    writeAudit(db, req, {
      action: 'update',
      entity: 'user',
      entityId: userId,
      summary: `Password changed for ${user.email}`,
    });
    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== USER ROUTES =====================

// Get all users
app.get('/api/users', attachUser, requireAdmin, (req, res) => {
  try {
    const users = db.prepare('SELECT id, email, full_name, avatar_url, role, permissions, created_at FROM users ORDER BY created_at DESC').all();
    res.json(users.map(formatUser));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get user by ID
app.get('/api/users/:id', attachUser, requireSelfOrAdmin(), (req, res) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(formatUser(user));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update user
app.put('/api/users/:id', attachUser, requireSelfOrAdmin(), (req, res) => {
  try {
    const { id } = req.params;
    const { fullName, avatarUrl, role: rawRole } = req.body;

    if (fullName !== undefined) {
      const name = String(fullName || '').trim();
      if (!name) {
        return res.status(400).json({ error: 'Full name is required' });
      }
      db.prepare("UPDATE users SET full_name = ?, updated_at = datetime('now') WHERE id = ?").run(name, id);
    }
    if (avatarUrl !== undefined) {
      db.prepare("UPDATE users SET avatar_url = ?, updated_at = datetime('now') WHERE id = ?").run(avatarUrl, id);
    }
    if (rawRole !== undefined) {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Only admin can change roles' });
      }
      const role = normalizeRole(rawRole);
      if (role === 'admin') {
        const target = db.prepare('SELECT role FROM users WHERE id = ?').get(id);
        const adminCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get();
        if (target?.role !== 'admin' && adminCount.count > 0) {
          return res.status(400).json({ error: 'Admin account already exists' });
        }
      } else if (role === 'cashier') {
        const target = db.prepare('SELECT role FROM users WHERE id = ?').get(id);
        if (target?.role === 'admin') {
          const adminCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get();
          if (adminCount.count <= 1) {
            return res.status(400).json({ error: 'Cannot demote the last admin' });
          }
        }
      }
      db.prepare("UPDATE users SET role = ?, updated_at = datetime('now') WHERE id = ?").run(role, id);
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    writeAudit(db, req, {
      action: 'update',
      entity: 'user',
      entityId: id,
      summary: `Updated user ${user.email}`,
    });
    res.json(formatUser(user));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update cashier permissions (admin only)
app.put('/api/users/:id/permissions', attachUser, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { pages, actions } = req.body;

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (user.role === 'admin') {
      return res.status(400).json({ error: 'Admin always has full access' });
    }

    const sanitized = sanitizePermissionsPayload(pages, actions);
    db.prepare("UPDATE users SET permissions = ?, updated_at = datetime('now') WHERE id = ?").run(
      JSON.stringify(sanitized),
      id
    );
    // Force re-login so cashier FE picks up new ACLs (stale localStorage otherwise).
    revokeUserSessions(id);

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'update',
      entity: 'user',
      entityId: id,
      summary: `Updated permissions for ${updated.email}`,
    });
    res.json(formatUser(updated));
  } catch (error) {
    const status = error?.statusCode === 400 ? 400 : 500;
    res.status(status).json({ error: error.message });
  }
});

// Delete user
app.delete('/api/users/:id', attachUser, requireAdmin, (req, res) => {
  try {
    const existing = db.prepare('SELECT id, email FROM users WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'User not found' });
    if (req.params.id === req.user.id) {
      return res.status(400).json({ error: 'You cannot delete your own account' });
    }
    revokeUserSessions(req.params.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
    writeAudit(db, req, {
      action: 'delete',
      entity: 'user',
      entityId: req.params.id,
      summary: `Deleted user ${existing.email}`,
    });
    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== PRODUCT ROUTES =====================

function syncProductUnitsPerPack(db, productId) {
  const row = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
  if (!row) return 0;
  const pack = resolveUnitsPerPack(row);
  if (pack > 0) {
    db.prepare('UPDATE products SET units_per_pack = ? WHERE id = ?').run(pack, productId);
  }
  return pack;
}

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
    trackImei: Boolean(Number(p.track_imei)),
    modelKey: p.model_key || '',
    compatibleModels: parseCompatibleModels(p.compatible_models),
    createdAt: p.created_at,
    updatedAt: p.updated_at,
  };
}

function getMergedTemplateConfig() {
  return readTemplateConfig(db);
}

// Distinct product categories (must be before /products/:id)
app.get('/api/products/categories', attachUser, (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const rows = db
      .prepare(
        `SELECT DISTINCT category AS category FROM products
         WHERE category IS NOT NULL AND TRIM(category) != ''
         ORDER BY category COLLATE NOCASE`
      )
      .all();
    res.json(rows.map((r) => r.category));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Distinct manufacturers / companies (must be before /products/:id)
app.get('/api/products/companies', attachUser, (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const rows = db
      .prepare(
        `SELECT DISTINCT company AS company FROM products
         WHERE company IS NOT NULL AND TRIM(company) != ''
         ORDER BY company COLLATE NOCASE`
      )
      .all();
    res.json(rows.map((r) => r.company));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Distinct phone model keys (compatible-models picker) — before /products/:id
app.get('/api/products/model-keys', attachUser, (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    res.json(listDistinctModelKeys(db));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get products — optional q / category / limit / offset (paged response when limit set)
app.get('/api/products', attachUser, (req, res) => {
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

    const where = [];
    const params = [];

    if (q) {
      where.push(
        `(name LIKE ? COLLATE NOCASE OR sku LIKE ? COLLATE NOCASE
          OR IFNULL(barcode,'') LIKE ? COLLATE NOCASE
          OR IFNULL(barcode_alt,'') LIKE ? COLLATE NOCASE
          OR IFNULL(company,'') LIKE ? COLLATE NOCASE
          OR IFNULL(generic_name,'') LIKE ? COLLATE NOCASE
          OR IFNULL(pack_size,'') LIKE ? COLLATE NOCASE
          OR IFNULL(location,'') LIKE ? COLLATE NOCASE
          OR IFNULL(model_key,'') LIKE ? COLLATE NOCASE
          OR EXISTS (
            SELECT 1 FROM product_units u
            WHERE u.product_id = products.id AND u.imei LIKE ? COLLATE NOCASE
          ))`
      );
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like, like, like, like, like);
    }
    if (category && category !== 'all') {
      where.push(`category = ? COLLATE NOCASE`);
      params.push(category);
    }
    const itemType = String(req.query.type || '').trim().toLowerCase();
    if (itemType === 'phone') {
      where.push('track_imei = 1');
    } else if (itemType === 'accessory') {
      where.push('(track_imei = 0 OR track_imei IS NULL)');
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = 'ORDER BY created_at DESC';

    if (!paged) {
      const UNPAGED_CAP = 5000;
      const products = db
        .prepare(`SELECT * FROM products ${whereSql} ${orderSql} LIMIT ?`)
        .all(...params, UNPAGED_CAP);
      return res.json(products.map((p) => stripProduct(mapProduct(p), req.perms)));
    }

    const total = db.prepare(`SELECT COUNT(*) AS c FROM products ${whereSql}`).get(...params).c;
    const products = db
      .prepare(`SELECT * FROM products ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
      .all(...params, limit || 100, offset);
    res.json({
      items: products.map((p) => stripProduct(mapProduct(p), req.perms)),
      total,
      limit: limit || 100,
      offset,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get product by ID
app.get('/api/products/:id', attachUser, (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }
    res.json(stripProduct(mapProduct(product), req.perms));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create product
app.post('/api/products', attachUser, requireAction('products.create'), (req, res) => {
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
      trackImei,
      modelKey,
      compatibleModels,
    } = req.body;

    const nameVal = String(name || '').trim();
    const skuVal = String(sku || '').trim().toUpperCase();
    if (!nameVal || !skuVal) {
      return res.status(400).json({ error: 'Item name and item code are required' });
    }

    const trackImeiOn = Boolean(trackImei);
    const modelKeyVal = normalizeModelKey(modelKey);
    const compatibleModelsJson = stringifyCompatibleModels(compatibleModels);
    const looseQtyVal = trackImeiOn ? 0 : Math.max(0, Number(looseQty) || 0);
    const unitsPerPackVal = trackImeiOn ? 0 : Math.floor(Number(unitsPerPack) || 0);
    const stockVal = trackImeiOn ? 0 : Math.max(0, Math.floor(Number(stock) || 0));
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
    if (!trackImeiOn && stripLike && unitsPerPackVal < 2) {
      return res.status(400).json({
        error: 'Tablets per strip is required for Strip / Tablet items (e.g. 10).',
      });
    }

    if (unitsPerPackVal > 1 && looseQtyVal >= unitsPerPackVal) {
      return res.status(400).json({
        error: `Loose tablets must be less than ${unitsPerPackVal} (tablets per strip).`,
      });
    }

    const batchMode = isBatchInventoryEnabled(db);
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

    const existingSku = db.prepare('SELECT id FROM products WHERE sku = ?').get(skuVal);
    if (existingSku) {
      return res.status(400).json({ error: 'Item code already exists' });
    }

    const barcodeVal = barcode || '';
    const barcodeAltVal = barcodeAlt || '';
    if (barcodeVal) {
      const clash = db
        .prepare('SELECT sku FROM products WHERE barcode = ? OR barcode_alt = ?')
        .get(barcodeVal, barcodeVal);
      if (clash) {
        return res.status(400).json({ error: `Barcode already used by ${clash.sku}` });
      }
    }
    if (barcodeAltVal) {
      const clash = db
        .prepare('SELECT sku FROM products WHERE barcode = ? OR barcode_alt = ?')
        .get(barcodeAltVal, barcodeAltVal);
      if (clash) {
        return res.status(400).json({ error: `Alternate barcode already used by ${clash.sku}` });
      }
    }

    const id = uuidv4();
    const packSizeVal =
      packSize || (unitsPerPackVal > 1 ? `${unitsPerPackVal}'s` : '');

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO products (
          id, name, sku, barcode, barcode_alt, unit, company, generic_name, pack_size,
          units_per_pack, loose_qty,
          cost_price, selling_price, wholesale_price, stock, reorder_level, max_stock,
          category, location, description, batch_no, expiry_date,
          track_imei, model_key, compatible_models
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        nameVal,
        skuVal,
        barcodeVal,
        barcodeAltVal,
        unitVal,
        company || '',
        genericName || '',
        packSizeVal,
        unitsPerPackVal > 1 ? unitsPerPackVal : 0,
        looseQtyVal,
        costVal,
        sellVal,
        wholeVal,
        stockVal,
        reorderLevel ?? getDefaultReorderLevel(db),
        maxStock ?? 0,
        category || '',
        String(location || '').trim(),
        description || null,
        batchNoVal,
        expiryDate || null,
        trackImeiOn ? 1 : 0,
        modelKeyVal,
        compatibleModelsJson
      );

      if (batchMode && (stockVal > 0 || looseQtyVal > 0)) {
        addBatchStock(db, {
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
        const adjNo = nextPrefixedNumber(db, 'stock_adjustments', 'adjustment_number', 'ADJ');
        db.prepare(
          `INSERT INTO stock_adjustments (
            id, adjustment_number, product_id, product_name, quantity_delta, loose_qty_delta, reason, notes
          ) VALUES (?, ?, ?, ?, ?, ?, 'opening', ?)`
        ).run(
          adjId,
          adjNo,
          id,
          nameVal,
          stockVal,
          unitsPerPackVal > 1 ? looseQtyVal : 0,
          'Opening stock from Item Master'
        );
      }

      syncProductUnitsPerPack(db, id);
    });
    tx();

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'create',
      entity: 'product',
      entityId: id,
      summary: `Created product ${nameVal} (${skuVal})`,
    });

    res.status(201).json(stripProduct(mapProduct(product), req.perms));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update product (partial-safe: missing fields keep existing values)
app.put('/api/products/:id', attachUser, requireAction('products.edit'), (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Item not found' });
    }

    const pick = (key, column = key) =>
      req.body[key] !== undefined ? req.body[key] : existing[column];

    const batchMode = isBatchInventoryEnabled(db);
    if (batchMode) pruneEmptyBatches(db, id);
    const hasBatches = batchMode && hasInStockBatches(db, id);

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
        return res.status(400).json({
          error: hasBatches
            ? 'Cannot change tablets per strip while batch stock exists. Use Stock Adjust.'
            : 'Cannot change tablets per strip while stock is on hand. Adjust stock to zero first.',
        });
      }
      if (req.body.unit !== undefined && String(req.body.unit) !== String(existing.unit)) {
        return res.status(400).json({
          error: hasBatches
            ? 'Cannot change unit while batch stock exists.'
            : 'Cannot change unit while stock is on hand.',
        });
      }
    }
    const costPrice = canPerformAction(req.perms, 'view.costPrice')
      ? pick('costPrice', 'cost_price')
      : existing.cost_price;
    const sellingPrice = pick('sellingPrice', 'selling_price');
    const wholesalePrice = canPerformAction(req.perms, 'view.costPrice')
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

    const trackImeiOn =
      req.body.trackImei !== undefined
        ? Boolean(req.body.trackImei)
        : Boolean(Number(existing.track_imei));
    const modelKeyVal =
      req.body.modelKey !== undefined
        ? normalizeModelKey(req.body.modelKey)
        : existing.model_key || '';
    const compatibleModelsJson =
      req.body.compatibleModels !== undefined
        ? stringifyCompatibleModels(req.body.compatibleModels)
        : existing.compatible_models || '[]';

    /** When batches exist, stock/batch qty is managed via Purchases & Stock Adjust — not item master. */
    /** IMEI phones: stock is derived from product_units. */
    const looseQty = trackImeiOn
      ? 0
      : hasBatches
        ? existing.loose_qty
        : req.body.looseQty !== undefined
          ? Math.max(0, Number(req.body.looseQty) || 0)
          : existing.loose_qty;
    let stock = trackImeiOn
      ? countInStockUnits(db, id)
      : hasBatches
        ? existing.stock
        : pick('stock');
    const batchNo = hasBatches || trackImeiOn ? existing.batch_no : pick('batchNo', 'batch_no');
    const expiryDate =
      hasBatches || trackImeiOn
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
      const existingSku = db.prepare('SELECT id FROM products WHERE sku = ? AND id != ?').get(sku, id);
      if (existingSku) {
        return res.status(400).json({ error: 'Item code already exists' });
      }
    }

    const unitLower = String(unit || existing.unit || '').toLowerCase();
    const stripLike = unitLower === 'strip' || unitLower === 'tablet' || unitLower === 'loose';
    if (!trackImeiOn && stripLike && unitsPerPackPick < 2) {
      return res.status(400).json({
        error: 'Tablets per strip is required for Strip / Tablet items (e.g. 10).',
      });
    }

    if (!trackImeiOn && unitsPerPackPick > 1 && looseQty >= unitsPerPackPick) {
      return res.status(400).json({
        error: `Loose tablets must be less than ${unitsPerPackPick} (tablets per strip).`,
      });
    }

    if (
      batchMode &&
      !hasBatches &&
      !trackImeiOn &&
      (nextStock > 0 || nextLoose > 0) &&
      isMissingExpiry(expiryDate)
    ) {
      return res.status(400).json({
        error: 'Expiry date is required when batch tracking is on and opening stock is entered.',
      });
    }
    if (
      batchMode &&
      !hasBatches &&
      !trackImeiOn &&
      (nextStock > 0 || nextLoose > 0) &&
      !String(batchNo || '').trim()
    ) {
      return res.status(400).json({
        error: 'Batch number is required when batch tracking is on and opening stock is entered.',
      });
    }

    for (const code of [barcode, barcodeAlt]) {
      const c = String(code || '').trim();
      if (!c) continue;
      const clash = db
        .prepare('SELECT sku FROM products WHERE (barcode = ? OR barcode_alt = ?) AND id != ?')
        .get(c, c, id);
      if (clash) {
        return res.status(400).json({ error: `Barcode already used by ${clash.sku}` });
      }
    }

    db.prepare(
      `UPDATE products SET
        name = ?, sku = ?, barcode = ?, barcode_alt = ?, unit = ?, company = ?,
        generic_name = ?, pack_size = ?, units_per_pack = ?, loose_qty = ?,
        cost_price = ?, selling_price = ?, wholesale_price = ?, stock = ?, reorder_level = ?, max_stock = ?,
        category = ?, location = ?, description = ?, batch_no = ?, expiry_date = ?,
        track_imei = ?, model_key = ?, compatible_models = ?,
        updated_at = datetime('now')
      WHERE id = ?`
    ).run(
      name,
      sku,
      barcode || '',
      barcodeAlt || '',
      unit || 'Pcs',
      company || '',
      genericName || '',
      packSize || '',
      trackImeiOn ? 0 : unitsPerPackPick > 1 ? unitsPerPackPick : 0,
      looseQty,
      costPrice,
      sellingPrice,
      wholesalePrice ?? 0,
      stock,
      reorderLevel ?? existing.reorder_level ?? getDefaultReorderLevel(db),
      maxStock ?? 0,
      category,
      location,
      description,
      batchNo || '',
      expiryDate,
      trackImeiOn ? 1 : 0,
      modelKeyVal,
      compatibleModelsJson,
      id
    );

    if (trackImeiOn) {
      syncProductStockFromUnits(db, id);
    } else if (batchMode && !hasBatches) {
      upsertProductOpeningBatch(db, id, {
        batchNo: batchNo || '',
        expiryDate,
        quantity: stock,
        looseQty,
        costPrice,
      });
    } else if (batchMode && hasBatches) {
      syncProductFromBatches(db, id);
    }

    // Ledger movement when master stock/loose changes (non-batch path, or first opening batch).
    if (!trackImeiOn && !hasBatches && (stockDelta !== 0 || looseDelta !== 0)) {
      const adjId = uuidv4();
      const adjNo = nextPrefixedNumber(db, 'stock_adjustments', 'adjustment_number', 'ADJ');
      const reason =
        prevStock === 0 && prevLoose === 0 && (stockDelta > 0 || looseDelta > 0)
          ? 'opening'
          : 'adjustment';
      db.prepare(
        `INSERT INTO stock_adjustments (
          id, adjustment_number, product_id, product_name, quantity_delta, loose_qty_delta, reason, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        adjId,
        adjNo,
        id,
        name,
        stockDelta,
        unitsPerPackPick > 1 ? looseDelta : 0,
        reason,
        reason === 'opening' ? 'Opening stock from Item Master' : 'Stock change from Item Master'
      );
    }

    syncProductUnitsPerPack(db, id);
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'update',
      entity: 'product',
      entityId: id,
      summary: `Updated product ${product.name} (${product.sku})`,
    });
    res.json(stripProduct(mapProduct(product), req.perms));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Product batches (multi-batch inventory)
app.get('/api/products/:id/batches', attachUser, (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const product = db.prepare('SELECT id FROM products WHERE id = ?').get(req.params.id);
    if (!product) return res.status(404).json({ error: 'Item not found' });
    pruneEmptyBatches(db, req.params.id);
    res.json(getProductBatches(db, req.params.id).map((b) => stripBatch(b, req.perms)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Lookup IMEI across catalog (POS scan)
app.get('/api/product-units/lookup', attachUser, (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const imei = normalizeImei(req.query.imei);
    if (!imei) return res.status(400).json({ error: 'IMEI required' });
    const unit = findUnitByImei(db, imei);
    if (!unit) return res.status(404).json({ error: 'IMEI not found' });
    res.json(unit);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/products/:id/units', attachUser, (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const product = db.prepare('SELECT id FROM products WHERE id = ?').get(req.params.id);
    if (!product) return res.status(404).json({ error: 'Item not found' });
    const status = req.query.status ? String(req.query.status) : undefined;
    res.json(listProductUnits(db, req.params.id, { status }));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/products/:id/units', attachUser, requireAction('products.edit'), (req, res) => {
  try {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    if (!product) return res.status(404).json({ error: 'Item not found' });
    const unit = addProductUnit(db, {
      productId: req.params.id,
      imei: req.body?.imei,
      serial: req.body?.serial,
      costPrice: req.body?.costPrice,
    });
    writeAudit(db, req, {
      action: 'create',
      entity: 'product_unit',
      entityId: unit.id,
      summary: `Added IMEI ${unit.imei} to ${product.name}`,
    });
    res.status(201).json(unit);
  } catch (error) {
    const msg = error.message || 'Failed to add IMEI';
    const status = /already exists|valid IMEI|does not track/i.test(msg) ? 400 : 500;
    res.status(status).json({ error: msg });
  }
});

app.delete('/api/products/:id/units/:unitId', attachUser, requireAction('products.edit'), (req, res) => {
  try {
    const product = db.prepare('SELECT id, name FROM products WHERE id = ?').get(req.params.id);
    if (!product) return res.status(404).json({ error: 'Item not found' });
    const unit = db.prepare('SELECT * FROM product_units WHERE id = ?').get(req.params.unitId);
    if (!unit || unit.product_id !== req.params.id) {
      return res.status(404).json({ error: 'IMEI unit not found' });
    }
    deleteProductUnit(db, req.params.unitId);
    writeAudit(db, req, {
      action: 'delete',
      entity: 'product_unit',
      entityId: req.params.unitId,
      summary: `Removed IMEI ${unit.imei} from ${product.name}`,
    });
    res.json({ ok: true });
  } catch (error) {
    const msg = error.message || 'Failed to remove IMEI';
    const status = /Only in-stock|not found/i.test(msg) ? 400 : 500;
    res.status(status).json({ error: msg });
  }
});

// Bulk import products from CSV (medicine master)
app.post('/api/products/import', attachUser, (req, res) => {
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
    const result = importProductsCsv(db, csv, {
      mode,
      uuidv4,
      req,
      canViewCost: canPerformAction(req.perms, 'view.costPrice'),
    });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete product
app.delete('/api/products/:id', attachUser, requireAction('products.delete'), (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Item not found' });
    }
    const id = req.params.id;
    const needle = `%"productId":"${id}"%`;
    const countLike = (table, col = 'items') => {
      try {
        return (
          Number(
            db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE ${col} LIKE ?`).get(needle)?.c
          ) || 0
        );
      } catch {
        return 0;
      }
    };
    const refs = {
      invoices: countLike('invoices'),
      returns: countLike('returns'),
      purchases: countLike('purchases'),
      purchaseReturns: countLike('purchase_returns'),
      quotations: countLike('quotations'),
      heldBills: countLike('held_bills'),
      stockAdjustments: 0,
    };
    try {
      refs.stockAdjustments =
        Number(
          db.prepare('SELECT COUNT(*) AS c FROM stock_adjustments WHERE product_id = ?').get(id)?.c
        ) || 0;
    } catch {
      /* optional table */
    }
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
    db.prepare('DELETE FROM product_batches WHERE product_id = ?').run(id);
    try {
      db.prepare('DELETE FROM stock_adjustments WHERE product_id = ?').run(id);
    } catch {
      /* table may not exist on very old DBs */
    }
    db.prepare('DELETE FROM products WHERE id = ?').run(id);
    writeAudit(db, req, {
      action: 'delete',
      entity: 'product',
      entityId: id,
      summary: existing
        ? `Deleted product ${existing.name} (${existing.sku})`
        : `Deleted product ${id}`,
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

app.get('/api/suppliers', attachUser, (req, res) => {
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

    const where = [];
    const params = [];
    if (q) {
      const like = `%${q}%`;
      const digitsOnly = q.replace(/\D/g, '');
      if (digitsOnly) {
        where.push(
          `(name LIKE ? COLLATE NOCASE OR phone LIKE ? OR REPLACE(REPLACE(REPLACE(IFNULL(phone,''), '-', ''), ' ', ''), '+', '') LIKE ? OR IFNULL(email,'') LIKE ? COLLATE NOCASE OR IFNULL(company,'') LIKE ? COLLATE NOCASE OR IFNULL(address,'') LIKE ? COLLATE NOCASE OR IFNULL(notes,'') LIKE ? COLLATE NOCASE)`
        );
        params.push(like, like, `%${digitsOnly}%`, like, like, like, like);
      } else {
        where.push(
          `(name LIKE ? COLLATE NOCASE OR phone LIKE ? OR IFNULL(email,'') LIKE ? COLLATE NOCASE OR IFNULL(company,'') LIKE ? COLLATE NOCASE OR IFNULL(address,'') LIKE ? COLLATE NOCASE OR IFNULL(notes,'') LIKE ? COLLATE NOCASE)`
        );
        params.push(like, like, like, like, like, like);
      }
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = 'ORDER BY name ASC';

    const purchaseAgg = db
      .prepare(
        `SELECT supplier_id as sid,
                COUNT(*) as bills,
                COALESCE(SUM(total), 0) as amount,
                MAX(created_at) as lastAt
         FROM purchases
         WHERE supplier_id IS NOT NULL AND supplier_id != ''
         GROUP BY supplier_id`
      )
      .all();
    const aggMap = new Map(purchaseAgg.map((r) => [r.sid, r]));

    const mapWithStats = (s) => {
      const st = aggMap.get(s.id);
      return mapSupplier(s, {
        due: calcSupplierDue(db, s.id),
        bills: Number(st?.bills) || 0,
        purchaseAmount: Number(st?.amount) || 0,
        lastPurchaseAt: st?.lastAt || undefined,
        openingLocked: supplierHasLedgerActivity(db, s.id),
      });
    };

    if (!paged) {
      const rows = db
        .prepare(`SELECT * FROM suppliers ${whereSql} ${orderSql} LIMIT 5000`)
        .all(...params);
      return res.json(rows.map(mapWithStats));
    }

    const total =
      Number(db.prepare(`SELECT COUNT(*) AS c FROM suppliers ${whereSql}`).get(...params)?.c) || 0;
    const pageLimit = limit || 100;
    const rows = db
      .prepare(`SELECT * FROM suppliers ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
      .all(...params, pageLimit, offset);
    const items = withStats ? rows.map(mapWithStats) : rows.map((s) => mapSupplier(s));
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

app.post('/api/suppliers', attachUser, requireAction('suppliers.create'), (req, res) => {
  try {
    const { name, phone, email, address, company, notes, openingBalance } = req.body;
    if (!name?.trim() || !phone?.trim()) {
      return res.status(400).json({ error: 'Supplier name and phone are required' });
    }
    const phoneTrim = phone.trim();
    const nameTrim = name.trim();
    if (phoneAlreadyTaken(db, 'suppliers', phoneTrim)) {
      return res.status(400).json({ error: 'A supplier with this phone already exists' });
    }
    const dupName = db
      .prepare('SELECT id FROM suppliers WHERE lower(name) = lower(?) LIMIT 1')
      .get(nameTrim);
    if (dupName) {
      return res.status(400).json({ error: 'A supplier with this name already exists' });
    }
    const opening = Math.max(0, Number(openingBalance) || 0);
    const id = uuidv4();
    db.prepare(
      `INSERT INTO suppliers (id, name, phone, email, address, company, notes, opening_balance)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      nameTrim,
      phoneTrim,
      email?.trim() || null,
      address?.trim() || null,
      company?.trim() || '',
      notes?.trim() || null,
      opening
    );
    writeAudit(db, req, {
      action: 'create',
      entity: 'supplier',
      entityId: id,
      summary: `Supplier created: ${nameTrim}`,
    });

    res.status(201).json(mapSupplier(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/suppliers/:id', attachUser, requireAction('suppliers.edit'), (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Supplier not found' });

    const nameRaw = req.body.name !== undefined ? req.body.name : existing.name;
    const phoneRaw = req.body.phone !== undefined ? req.body.phone : existing.phone;
    const name = typeof nameRaw === 'string' ? nameRaw.trim() : '';
    const phone = typeof phoneRaw === 'string' ? phoneRaw.trim() : '';
    if (!name || !phone) {
      return res.status(400).json({ error: 'Supplier name and phone are required' });
    }

    if (phoneAlreadyTaken(db, 'suppliers', phone, id)) {
      return res.status(400).json({ error: 'A supplier with this phone already exists' });
    }
    const dupName = db
      .prepare('SELECT id FROM suppliers WHERE lower(name) = lower(?) AND id != ? LIMIT 1')
      .get(name, id);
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
      if (
        Math.abs(nextOpening - prevOpening) > 0.001 &&
        supplierHasLedgerActivity(db, id)
      ) {
        return res.status(400).json({
          error:
            'Opening balance is locked after purchases, returns, or payments. Use a supplier payment / return instead.',
        });
      }
      opening = nextOpening;
    }

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE suppliers SET name = ?, phone = ?, email = ?, address = ?, company = ?, notes = ?,
         opening_balance = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(name, phone, email, address, company || '', notes, opening, id);

      // Keep denormalized names in sync for live lookups
      if (name !== existing.name) {
        db.prepare(`UPDATE purchases SET supplier_name = ? WHERE supplier_id = ?`).run(name, id);
        db.prepare(`UPDATE purchase_returns SET supplier_name = ? WHERE supplier_id = ?`).run(name, id);
        db.prepare(`UPDATE supplier_payments SET supplier_name = ? WHERE supplier_id = ?`).run(name, id);
      }
    });
    tx();

    writeAudit(db, req, {
      action: 'update',
      entity: 'supplier',
      entityId: id,
      summary: `Supplier updated: ${name}`,
    });
    res.json(mapSupplier(db.prepare('SELECT * FROM suppliers WHERE id = ?').get(id)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/suppliers/:id', attachUser, requireAction('suppliers.delete'), (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Supplier not found' });

    const purchaseCount =
      db.prepare('SELECT COUNT(*) as c FROM purchases WHERE supplier_id = ?').get(req.params.id)?.c ||
      0;
    const returnCount =
      db
        .prepare('SELECT COUNT(*) as c FROM purchase_returns WHERE supplier_id = ?')
        .get(req.params.id)?.c || 0;
    const paymentCount =
      db
        .prepare('SELECT COUNT(*) as c FROM supplier_payments WHERE supplier_id = ?')
        .get(req.params.id)?.c || 0;
    const due = calcSupplierDue(db, req.params.id);
    if (purchaseCount > 0 || returnCount > 0 || paymentCount > 0 || Math.abs(due) > 0.001) {
      return res.status(400).json({
        error: `Cannot delete supplier with history (purchases ${purchaseCount}, returns ${returnCount}, payments ${paymentCount}, due ${due}). Clear payables first or keep the master for records.`,
      });
    }

    db.prepare('DELETE FROM suppliers WHERE id = ?').run(req.params.id);
    writeAudit(db, req, {
      action: 'delete',
      entity: 'supplier',
      entityId: req.params.id,
      summary: `Supplier deleted: ${existing.name}`,
    });
    res.json({ message: 'Supplier deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== PURCHASE ROUTES =====================

function mapPurchase(row, perms) {
  const paidAmount = row.paid_amount ?? 0;
  const total = row.total || 0;
  let returnCredit = 0;
  try {
    returnCredit =
      db
        .prepare(
          `SELECT COALESCE(SUM(total), 0) AS t FROM purchase_returns WHERE purchase_id = ?`
        )
        .get(row.id)?.t || 0;
  } catch {
    returnCredit = 0;
  }
  returnCredit = Number(returnCredit) || 0;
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
    /** Bill balance after returns on this bill (register vs payables hint). */
    netAfterReturns: netDue,
    dueDate: row.due_date || undefined,
    status,
    payMethod: normalizePurchasePayMethod(row.pay_method),
    notes: row.notes || undefined,
    createdAt: row.created_at,
  };
}

function nextPurchaseNumber() {
  const row = db
    .prepare(
      `SELECT purchase_number FROM purchases
       WHERE purchase_number LIKE 'PUR-%'
       ORDER BY CAST(substr(purchase_number, 5) AS INTEGER) DESC
       LIMIT 1`
    )
    .get();
  let n = 1;
  if (row?.purchase_number) {
    const m = String(row.purchase_number).match(/^PUR-(\d+)$/i);
    if (m) n = Number(m[1]) + 1;
  }
  let candidate = `PUR-${String(n).padStart(6, '0')}`;
  while (db.prepare('SELECT 1 FROM purchases WHERE purchase_number = ?').get(candidate)) {
    n += 1;
    candidate = `PUR-${String(n).padStart(6, '0')}`;
  }
  return candidate;
}

app.get('/api/purchases', attachUser, requirePage('purchases'), (req, res) => {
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

    const shopTz = resolveReportTz(db, req.query.timeZone || req.query.tz);
    const { startSql, endSql } = shopRangeUtcSql(from || null, to || null, shopTz);
    const dateClauses = [];
    const dateParams = [];
    if (startSql) {
      dateClauses.push('created_at >= ?');
      dateParams.push(startSql);
    }
    if (endSql) {
      dateClauses.push('created_at < ?');
      dateParams.push(endSql);
    }
    const dateWhereSql = dateClauses.length ? `WHERE ${dateClauses.join(' AND ')}` : '';
    let rows = db
      .prepare(`SELECT * FROM purchases ${dateWhereSql} ORDER BY created_at DESC`)
      .all(...dateParams);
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
      return res.json(rows.slice(0, UNPAGED_CAP).map((r) => mapPurchase(r, req.perms)));
    }
    const total = rows.length;
    const pageLimit = limit || 50;
    const slice = rows.slice(offset, offset + pageLimit);
    res.json({
      items: slice.map((r) => mapPurchase(r, req.perms)),
      total,
      limit: pageLimit,
      offset,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/purchases/:id', attachUser, requirePage('purchases'), (req, res) => {
  try {
    const row = db.prepare('SELECT * FROM purchases WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Purchase not found' });
    res.json(mapPurchase(row, req.perms));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/purchases', attachUser, requireAction('purchases.create'), (req, res) => {
  try {
    const { supplierId, supplierName, items, discount, notes, paidAmount, dueDate, payMethod } =
      req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Add at least one item' });
    }

    const shopTzForClose = readShopTimezone(db);
    const todayBusinessDate = toDateKeyInTz(new Date().toISOString(), shopTzForClose);
    if (isBusinessDateClosed(todayBusinessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot save: ${todayBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    const due =
      typeof dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? dueDate : null;

    let resolvedSupplierId = supplierId || null;
    let resolvedSupplierName = (supplierName || '').trim() || 'Walk-in Supplier';
    if (resolvedSupplierId) {
      const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(resolvedSupplierId);
      if (!supplier) {
        return res.status(400).json({ error: 'Supplier not found — pick from Supplier Master' });
      }
      resolvedSupplierId = supplier.id;
      resolvedSupplierName = supplier.name;
    }

    const batchMode = isBatchInventoryEnabled(db);
    const normalizedItems = [];
    let subtotal = 0;

    for (const item of items) {
      if (!item?.productId) throw new Error('Each line needs a product');
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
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

    const purchaseNumber = nextPurchaseNumber();
    const id = uuidv4();
    const storedItems = [];

    const tx = db.transaction(() => {
      for (const item of normalizedItems) {
        const qty = Number(item.receivedQty) || 0;
        const looseQty = Math.max(0, Number(item.looseQty) || 0);
        if ((qty <= 0 && looseQty <= 0) || !item.productId) {
          storedItems.push(item);
          continue;
        }

        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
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
          const batchId = addBatchStock(db, {
            productId: item.productId,
            batchNo,
            expiryDate,
            quantity: qty,
            looseQty,
            costPrice: nextCost,
          });
          if (canUpdateTp) {
            db.prepare(
              `UPDATE products SET cost_price = ?, updated_at = datetime('now') WHERE id = ?`
            ).run(tradePrice, item.productId);
          }
          storedItems.push({ ...item, batchId, looseQty });
        } else if (pack > 1 && looseQty > 0) {
          db.prepare(
            `UPDATE products SET
              stock = stock + ?,
              loose_qty = COALESCE(loose_qty, 0) + ?,
              cost_price = ?,
              batch_no = ?,
              expiry_date = ?,
              updated_at = datetime('now')
            WHERE id = ?`
          ).run(qty, looseQty, nextCost, batchNo || '', expiryDate || null, item.productId);
          const fresh = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
          let strips = Number(fresh.stock) || 0;
          let loose = Number(fresh.loose_qty) || 0;
          while (loose >= pack) {
            loose -= pack;
            strips += 1;
          }
          db.prepare(
            `UPDATE products SET stock = ?, loose_qty = ?, updated_at = datetime('now') WHERE id = ?`
          ).run(strips, loose, item.productId);
          storedItems.push({ ...item, looseQty });
        } else {
          db.prepare(
            `UPDATE products SET
              stock = stock + ?,
              cost_price = ?,
              batch_no = ?,
              expiry_date = ?,
              updated_at = datetime('now')
            WHERE id = ?`
          ).run(qty, nextCost, batchNo || '', expiryDate || null, item.productId);
          storedItems.push({ ...item, looseQty });
        }
      }

      db.prepare(
        `INSERT INTO purchases (
          id, purchase_number, supplier_id, supplier_name, items, subtotal, discount, total, notes,
          paid_amount, due_date, status, pay_method
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        purchaseNumber,
        resolvedSupplierId,
        resolvedSupplierName,
        JSON.stringify(storedItems),
        subtotal,
        discountAmt,
        billTotal,
        notes || null,
        paid,
        due,
        status,
        billPayMethod
      );
    });

    tx();
    const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'create',
      entity: 'purchase',
      entityId: id,
      summary: `Purchase ${purchaseNumber}: ${resolvedSupplierName} ${billTotal}`,
    });
    res.status(201).json(mapPurchase(purchase, req.perms));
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

app.delete('/api/purchases/:id', attachUser, requireAction('purchases.delete'), (req, res) => {
  try {
    const { id } = req.params;
    const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id);
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

    const purchaseBusinessDate = toDateKeyInTz(purchase.created_at, readShopTimezone(db));
    if (isBusinessDateClosed(purchaseBusinessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot delete: ${purchaseBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    const linkedReturns =
      db.prepare('SELECT COUNT(*) as c FROM purchase_returns WHERE purchase_id = ?').get(id)?.c || 0;
    if (linkedReturns > 0) {
      return res.status(400).json({
        error: `Cannot delete: ${linkedReturns} purchase return(s) linked. Delete returns first.`,
      });
    }

    const payRows = db
      .prepare(
        `SELECT payment_number, allocations FROM supplier_payments
         WHERE supplier_id = ? AND allocations IS NOT NULL AND allocations != ''`
      )
      .all(purchase.supplier_id || '');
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
    const batchMode = isBatchInventoryEnabled(db);
    const tx = db.transaction(() => {
      for (const item of items) {
        const qty =
          item.receivedQty != null ? Number(item.receivedQty) || 0 : Number(item.quantity) || 0;
        const looseQty = Math.max(0, Number(item.looseQty) || 0);
        if ((qty <= 0 && looseQty <= 0) || !item.productId) continue;
        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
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
            deductTabletsFromBatch(db, item.batchId, qty * pack + looseQty, pack);
            syncProductFromBatches(db, item.productId);
          } else {
            const taken = reduceBatchStock(db, item.batchId, qty, { exact: true });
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
          deductTabletsFromProduct(db, product, need, pack);
        } else {
          const stock = Number(product.stock) || 0;
          if (stock + 0.001 < qty) {
            throw new Error(
              `Cannot reverse ${product.name}: stock short (need ${qty}, have ${stock})`
            );
          }
          db.prepare(
            `UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?`
          ).run(qty, item.productId);
        }
      }
      db.prepare('DELETE FROM purchases WHERE id = ?').run(id);
    });
    tx();
    writeAudit(db, req, {
      action: 'delete',
      entity: 'purchase',
      entityId: id,
      summary: `Deleted purchase ${purchase.purchase_number}`,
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
app.get('/api/customers', attachUser, (req, res) => {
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

    const where = [];
    const params = [];
    if (q) {
      const like = `%${q}%`;
      const digitsOnly = q.replace(/\D/g, '');
      if (digitsOnly) {
        // Phone can be stored with dashes/spaces (e.g. "0300-1234567") — strip both sides
        // of the comparison to digits-only so a search like "03001234567" still matches.
        where.push(
          `(name LIKE ? COLLATE NOCASE OR phone LIKE ? OR REPLACE(REPLACE(REPLACE(IFNULL(phone,''), '-', ''), ' ', ''), '+', '') LIKE ? OR IFNULL(email,'') LIKE ? COLLATE NOCASE OR IFNULL(address,'') LIKE ? COLLATE NOCASE OR IFNULL(notes,'') LIKE ? COLLATE NOCASE)`
        );
        params.push(like, like, `%${digitsOnly}%`, like, like, like);
      } else {
        where.push(
          `(name LIKE ? COLLATE NOCASE OR phone LIKE ? OR IFNULL(email,'') LIKE ? COLLATE NOCASE OR IFNULL(address,'') LIKE ? COLLATE NOCASE OR IFNULL(notes,'') LIKE ? COLLATE NOCASE)`
        );
        params.push(like, like, like, like, like);
      }
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = 'ORDER BY created_at DESC';

    if (!paged) {
      // Default-capped even in the "unpaged" shape, so a caller that forgets to pass
      // limit/paged can't pull the entire customer table on every load.
      const customers = db
        .prepare(`SELECT * FROM customers ${whereSql} ${orderSql} LIMIT 5000`)
        .all(...params);
      return res.json(customers.map(mapCustomerRow));
    }

    const total = db.prepare(`SELECT COUNT(*) AS c FROM customers ${whereSql}`).get(...params).c;
    const pageLimit = limit || 100;
    const customers = db
      .prepare(`SELECT * FROM customers ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
      .all(...params, pageLimit, offset);

    const billStmt = db.prepare(
      `SELECT COUNT(*) AS bills, COALESCE(SUM(total), 0) AS spent, MAX(created_at) AS lastAt
       FROM invoices WHERE customer_id = ?`
    );

    const items = customers.map((c) => {
      const row = mapCustomerRow(c, {
        openingLocked: customerHasLedgerActivity(db, c.id),
      });
      if (!withStats) return row;
      const st = billStmt.get(c.id);
      return {
        ...row,
        bills: Number(st?.bills) || 0,
        spent: Number(st?.spent) || 0,
        lastAt: st?.lastAt || undefined,
      };
    });

    let summary = { total, withSales: 0, totalSpent: 0 };
    if (withStats) {
      const agg = db
        .prepare(
          `SELECT
             COUNT(*) AS total,
             COALESCE(SUM(CASE WHEN inv.bills > 0 THEN 1 ELSE 0 END), 0) AS withSales,
             COALESCE(SUM(inv.spent), 0) AS totalSpent
           FROM customers c
           LEFT JOIN (
             SELECT customer_id,
                    COUNT(*) AS bills,
                    COALESCE(SUM(total), 0) AS spent
             FROM invoices
             WHERE customer_id IS NOT NULL AND customer_id != ''
             GROUP BY customer_id
           ) inv ON inv.customer_id = c.id
           ${whereSql}`
        )
        .get(...params);
      summary = {
        total: Number(agg?.total) || total,
        withSales: Number(agg?.withSales) || 0,
        totalSpent: Number(agg?.totalSpent) || 0,
      };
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

app.get('/api/customers/:id', attachUser, (req, res) => {
  try {
    if (!canReadCustomers(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Customer not found' });
    res.json(
      mapCustomerRow(row, {
        openingLocked: customerHasLedgerActivity(db, row.id),
        due: calcCustomerCreditBalance(db, row.id),
      })
    );
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create customer
app.post('/api/customers', attachUser, requireAction('customers.create'), (req, res) => {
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

    if (phoneAlreadyTaken(db, 'customers', phone)) {
      return res.status(400).json({ error: 'A customer with this phone already exists' });
    }
    // Note: intentionally no duplicate-name block — many unrelated pharmacy customers
    // legitimately share common names. Phone number is the real uniqueness check above.

    const id = uuidv4();

    db.prepare(
      `INSERT INTO customers (id, name, email, phone, address, notes, opening_balance)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, name, email, phone, address, notes, opening);

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'create',
      entity: 'customer',
      entityId: id,
      summary: `Created customer ${name}`,
    });

    res.status(201).json(mapCustomerRow(customer));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update customer
app.put('/api/customers/:id', attachUser, requireAction('customers.edit'), (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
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

    if (phoneAlreadyTaken(db, 'customers', phone, id)) {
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
      if (
        Math.abs(nextOpening - prevOpening) > 0.001 &&
        customerHasLedgerActivity(db, id)
      ) {
        return res.status(400).json({
          error:
            'Opening balance is locked after invoices, returns, payments, or quotations. Use credit collect / sale return instead.',
        });
      }
      opening = nextOpening;
    }

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE customers SET name = ?, email = ?, phone = ?, address = ?, notes = ?,
         opening_balance = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(name, email, phone, address, notes, opening, id);

      if (name !== existing.name) {
        db.prepare(`UPDATE invoices SET customer_name = ? WHERE customer_id = ?`).run(name, id);
        db.prepare(`UPDATE returns SET customer_name = ? WHERE customer_id = ?`).run(name, id);
        db.prepare(`UPDATE credit_payments SET customer_name = ? WHERE customer_id = ?`).run(name, id);
        try {
          db.prepare(`UPDATE quotations SET customer_name = ? WHERE customer_id = ?`).run(name, id);
        } catch {
          /* optional table */
        }
        try {
          db.prepare(`UPDATE held_bills SET customer_name = ? WHERE customer_id = ?`).run(name, id);
        } catch {
          /* optional table */
        }
      }
    });
    tx();

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'update',
      entity: 'customer',
      entityId: id,
      summary: `Updated customer ${name}`,
    });
    res.json(mapCustomerRow(customer));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete customer
app.delete('/api/customers/:id', attachUser, requireAction('customers.delete'), (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Customer not found' });

    const invoiceCount =
      db.prepare('SELECT COUNT(*) as c FROM invoices WHERE customer_id = ?').get(req.params.id)?.c ||
      0;
    const returnCount =
      db.prepare('SELECT COUNT(*) as c FROM returns WHERE customer_id = ?').get(req.params.id)?.c || 0;
    const paymentCount =
      db
        .prepare('SELECT COUNT(*) as c FROM credit_payments WHERE customer_id = ?')
        .get(req.params.id)?.c || 0;
    let quotationCount = 0;
    try {
      quotationCount =
        db
          .prepare(
            `SELECT COUNT(*) as c FROM quotations WHERE customer_id = ? AND status = 'open'`
          )
          .get(req.params.id)?.c || 0;
    } catch {
      quotationCount = 0;
    }
    let heldCount = 0;
    try {
      heldCount =
        db.prepare('SELECT COUNT(*) as c FROM held_bills WHERE customer_id = ?').get(req.params.id)
          ?.c || 0;
    } catch {
      heldCount = 0;
    }
    const due = calcCustomerCreditBalance(db, req.params.id);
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

    db.prepare('DELETE FROM customers WHERE id = ?').run(req.params.id);
    writeAudit(db, req, {
      action: 'delete',
      entity: 'customer',
      entityId: req.params.id,
      summary: `Deleted customer ${existing.name}`,
    });
    res.json({ message: 'Customer deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== INVOICE ROUTES =====================

function mapInvoice(row, perms, extras = {}) {
  const createdBy = row.created_by || extras.createdBy || null;
  let createdByName = extras.createdByName;
  if (createdByName == null && createdBy) {
    try {
      const u = db.prepare('SELECT full_name FROM users WHERE id = ?').get(createdBy);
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
  const map = Object.create(null);
  if (!ids?.length) return map;
  const placeholders = ids.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT invoice_id AS id, COUNT(*) AS c
       FROM returns
       WHERE invoice_id IN (${placeholders})
       GROUP BY invoice_id`
    )
    .all(...ids);
  for (const r of rows) map[r.id] = Number(r.c) || 0;
  return map;
}

/** Resolve payment portions for an invoice row (legacy-safe). */
// invoicePaymentSplit / invoiceCreditPortion imported from customerCredit.js

// Get invoices — optional q / from / to / limit / offset
app.get('/api/invoices', attachUser, (req, res) => {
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
        : readShopTimezone(db);
    const limitRaw = parseInt(String(req.query.limit || ''), 10);
    const offsetRaw = parseInt(String(req.query.offset || ''), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
    const paged = limit > 0 || String(req.query.paged || '') === '1';

    const where = [];
    const params = [];
    if (q) {
      where.push(
        `(invoice_number LIKE ? COLLATE NOCASE OR customer_name LIKE ? COLLATE NOCASE OR IFNULL(notes,'') LIKE ? COLLATE NOCASE)`
      );
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    // Shop-TZ business dates (same calendar as Day Close) — not SQLite date(created_at) UTC
    const { startSql, endSql } = shopRangeUtcSql(from, to, timeZone);
    if (startSql) {
      where.push(`created_at >= ?`);
      params.push(startSql);
    }
    if (endSql) {
      where.push(`created_at < ?`);
      params.push(endSql);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = 'ORDER BY created_at DESC';

    if (!paged) {
      // Defensive cap even for the legacy "give me everything" shape — a shop with
      // years of history could otherwise load its entire invoice table (and every
      // line-item JSON blob) into memory on a single unbounded request.
      const UNPAGED_CAP = 5000;
      const invoices = db
        .prepare(`SELECT * FROM invoices ${whereSql} ${orderSql} LIMIT ?`)
        .all(...params, UNPAGED_CAP);
      const counts = returnCountsByInvoiceIds(invoices.map((i) => i.id));
      return res.json(
        invoices.map((i) => mapInvoice(i, req.perms, { returnCount: counts[i.id] || 0 }))
      );
    }

    const aggregates = db
      .prepare(
        `SELECT COUNT(*) AS count,
                COALESCE(SUM(total), 0) AS sales,
                COALESCE(SUM(discount), 0) AS discount,
                COALESCE(SUM(profit), 0) AS profit
         FROM invoices ${whereSql}`
      )
      .get(...params);
    const invoices = db
      .prepare(`SELECT * FROM invoices ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
      .all(...params, limit || 100, offset);
    const counts = returnCountsByInvoiceIds(invoices.map((i) => i.id));
    const items = invoices.map((i) =>
      mapInvoice(i, req.perms, { returnCount: counts[i.id] || 0 })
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
app.get('/api/invoices/count', attachUser, (req, res) => {
  try {
    if (!canReadInvoices(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const result = db.prepare('SELECT COUNT(*) as count FROM invoices').get();
    res.json({ count: result.count });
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
app.get('/api/invoices/export', attachUser, (req, res) => {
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
        : readShopTimezone(db);

    const where = [];
    const params = [];
    if (q) {
      where.push(
        `(invoice_number LIKE ? COLLATE NOCASE OR customer_name LIKE ? COLLATE NOCASE OR IFNULL(notes,'') LIKE ? COLLATE NOCASE)`
      );
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    const { startSql, endSql } = shopRangeUtcSql(from, to, timeZone);
    if (startSql) {
      where.push(`created_at >= ?`);
      params.push(startSql);
    }
    if (endSql) {
      where.push(`created_at < ?`);
      params.push(endSql);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    // Cap unbounded exports so a full-history dump cannot OOM the process.
    const EXPORT_CAP = 10000;
    const rows = db
      .prepare(`SELECT * FROM invoices ${whereSql} ORDER BY created_at DESC LIMIT ?`)
      .all(...params, EXPORT_CAP)
      .map((i) => mapInvoice(i, req.perms));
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
      cells.push(
        escapeCsvCell(inv.tax ?? 0),
        escapeCsvCell(inv.paymentMethod || ''),
        escapeCsvCell(inv.cashAmount ?? 0),
        escapeCsvCell(inv.cardAmount ?? 0),
        escapeCsvCell(inv.bankAmount ?? 0),
        escapeCsvCell(inv.chequeAmount ?? 0),
        escapeCsvCell(inv.jazzcashAmount ?? 0),
        escapeCsvCell(inv.easypaisaAmount ?? 0),
        escapeCsvCell(inv.creditAmount ?? 0),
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

app.get('/api/invoices/:id', attachUser, (req, res) => {
  try {
    if (!canReadInvoices(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const row = db.prepare('SELECT * FROM invoices WHERE id = ?').get(req.params.id);
    if (!row) return res.status(404).json({ error: 'Invoice not found' });
    const counts = returnCountsByInvoiceIds([row.id]);
    res.json(mapInvoice(row, req.perms, { returnCount: counts[row.id] || 0 }));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create invoice
app.post('/api/invoices', attachUser, requirePage('pos'), (req, res) => {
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

    const shopTzForClose = readShopTimezone(db);
    const todayBusinessDate = toDateKeyInTz(new Date().toISOString(), shopTzForClose);
    if (isBusinessDateClosed(todayBusinessDate) && req.user.role !== 'admin') {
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
      const productRow = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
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

    const tplForTax = getMergedTemplateConfig();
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

    const tpl = getMergedTemplateConfig();
    const batchMode = Boolean(tpl.showBatchExpiry);
    const managerOverridePin = req.body.managerOverridePin;
    let overrideAuthorized = false;
    const overrideLines = [];

    const isAdminUser = req.user?.role === 'admin';
    const pinUserId = req.user?.id || 'anon';

    const authorizeManagerOverride = () => {
      if (overrideAuthorized) return { ok: true };
      if (!managerOverridePin) return { ok: false, needsPin: true };
      const pinResult = attemptManagerPin(db, readTemplateConfig, managerOverridePin, pinUserId);
      if (!pinResult.ok) {
        if (pinResult.locked && pinResult.fails) {
          writeAudit(db, req, {
            action: 'auth.manager_pin_lock',
            entity: 'auth',
            entityId: pinUserId,
            summary: 'Manager PIN locked after repeated failures',
            meta: { fails: pinResult.fails, source: 'invoice' },
          });
        } else if (pinResult.status === 403) {
          writeAudit(db, req, {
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
      const product = db.prepare('SELECT name FROM products WHERE id = ?').get(pid);
      const check = validateSaleItemExpiry(db, item, product?.name || item.productName, {
        batchMode,
        allowExpired: false,
      });
      if (!check.ok) {
        if (isAdminUser) {
          overrideAuthorized = true;
        } else {
          const auth = authorizeManagerOverride();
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
          getSellableHeadBatch(db, pid) || getFefoHeadBatch(db, pid);
        if (!head?.id || head.id === pickedId) continue;
        if (isAdminUser) {
          overrideAuthorized = true;
          continue;
        }
        const auth = authorizeManagerOverride();
        if (!auth.ok && !auth.needsPin) {
          return res.status(auth.status).json({ error: auth.error });
        }
        if (!overrideAuthorized) {
          const product = db.prepare('SELECT name FROM products WHERE id = ?').get(pid);
          const name = product?.name || item.productName || 'item';
          return res.status(400).json({
            error: `Non-FEFO batch for ${name}: manager PIN required to sell a later batch`,
          });
        }
      }
    }

    // IMEI phones: each line qty must be 1 and unitId/imei required
    for (const item of items) {
      const pid = item?.productId;
      if (!pid) continue;
      const productRow = db.prepare('SELECT name, track_imei FROM products WHERE id = ?').get(pid);
      if (!productRow || !Number(productRow.track_imei)) continue;
      const qty = Number(item.quantity) || 0;
      if (qty !== 1) {
        return res.status(400).json({
          error: `${productRow.name}: sell one handset (qty 1) per IMEI line`,
        });
      }
      if (!item.unitId && !item.imei) {
        return res.status(400).json({
          error: `${productRow.name}: scan or select IMEI before sale`,
        });
      }
    }

    const id = uuidv4();
    const storedItems = [];
    let invoiceNumber;

    const tx = db.transaction(() => {
      invoiceNumber = nextPrefixedNumber(db, 'invoices', 'invoice_number', 'INV');
      for (const item of items) {
        const qty = Number(item.quantity) || 0;
        if (qty <= 0 || !item.productId) {
          storedItems.push(item);
          continue;
        }

        const productForImei = db
          .prepare('SELECT * FROM products WHERE id = ?')
          .get(item.productId);
        if (productForImei && Number(productForImei.track_imei)) {
          const sold = sellProductUnit(db, {
            productId: item.productId,
            unitId: item.unitId,
            imei: item.imei,
            invoiceId: id,
          });
          storedItems.push({
            ...item,
            lineId: item.lineId || uuidv4(),
            quantity: 1,
            unitId: sold.unitId,
            imei: sold.imei,
            costPrice: sold.costPrice,
          });
          continue;
        }

        if (batchMode) {
          const productRow = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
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
              ? deductTabletsFromBatch(db, item.batchId, tablets, pack)
              : deductTabletsFefo(db, item.productId, tablets, pack);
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
              ? deductFromBatch(db, item.batchId, qty)
              : deductFefo(db, item.productId, qty);
            const lineCost = allocations.reduce((sum, a) => sum + a.qty * a.costPrice, 0);
            const avgCost = qty > 0 ? lineCost / qty : Number(item.costPrice) || 0;
            storedItems.push({
              ...storedLine,
              costPrice: avgCost,
              batchAllocations: allocations,
            });
          }
        } else {
          const productRow = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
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
            deductTabletsFromProduct(db, productRow, tablets, pack);
          } else {
            const currentStock = Number(productRow?.stock) || 0;
            if (currentStock < qty) {
              throw new Error(`Insufficient stock for ${productRow?.name || item.productName || 'item'}`);
            }
            const stockResult = db
              .prepare(
                "UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ? AND stock >= ?"
              )
              .run(qty, item.productId, qty);
            if (!stockResult.changes) {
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

      db.prepare(
        `INSERT INTO invoices (
          id, invoice_number, customer_id, customer_name, items,
          subtotal, discount, tax, total, profit, payment_method,
          cash_amount, card_amount, credit_amount,
          bank_amount, cheque_amount, jazzcash_amount, easypaisa_amount,
          notes, salesman, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        invoiceNumber,
        customerId || null,
        customerName,
        JSON.stringify(storedItems),
        subtotal,
        discountNum,
        Math.max(0, taxAmount),
        total,
        serverProfit,
        method,
        cash,
        card,
        credit,
        bank,
        cheque,
        jazzcash,
        easypaisa,
        notes || null,
        typeof salesman === 'string' ? salesman.trim() : '',
        req.user?.id || null
      );
    });

    tx();

    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'create',
      entity: 'invoice',
      entityId: id,
      summary: `Sale ${invoiceNumber}`,
    });
    if (overrideLines.length > 0) {
      writeAudit(db, req, {
        action: 'override',
        entity: 'invoice',
        entityId: id,
        summary: `Manager expiry override on ${invoiceNumber}: ${overrideLines
          .map((item) => describeExpiryOverrideItem(db, item, batchMode))
          .join('; ')}`,
      });
    }
    res.status(201).json(mapInvoice(invoice, req.perms));
  } catch (error) {
    const status = /insufficient stock|expired|not found|does not match|cannot exceed|closed business day|IMEI|handset/i.test(
      error.message
    )
      ? 400
      : 500;
    res.status(status).json({ error: error.message });
  }
});

// Delete invoice
app.delete('/api/invoices/:id', attachUser, requireAction('invoices.delete'), (req, res) => {
  try {
    const { id } = req.params;

    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    const shopTz = readShopTimezone(db);
    const businessDate = toDateKeyInTz(invoice.created_at, shopTz);
    if (isBusinessDateClosed(businessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot delete: ${businessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    // A return already restored stock for some/all of these items. Restoring the full
    // sold quantity again on invoice delete would double-count that stock. Require the
    // returns to be removed first so each restore only ever happens once.
    const linkedReturns = db.prepare('SELECT COUNT(*) as count FROM returns WHERE invoice_id = ?').get(id);
    if ((linkedReturns?.count || 0) > 0) {
      return res.status(400).json({
        error: `Cannot delete: this sale has ${linkedReturns.count} return(s) against it. Delete the return(s) first, then delete the sale.`,
      });
    }

    // Credit sale delete can orphan collections (AR would go negative). Require reversing
    // credit payments first when removing this invoice's credit portion would do that.
    const creditPortion = invoiceCreditPortion(invoice);
    if (creditPortion > 0.001 && invoice.customer_id) {
      const paymentsTotal =
        Number(
          db
            .prepare(
              `SELECT COALESCE(SUM(amount), 0) as total FROM credit_payments WHERE customer_id = ?`
            )
            .get(invoice.customer_id)?.total
        ) || 0;
      if (paymentsTotal > 0.001) {
        const balance = customerCreditBalance(invoice.customer_id);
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
    const batchMode = isBatchInventoryEnabled(db);
    const productIds = [];
    const tx = db.transaction(() => {
      for (const item of items) {
        if (!item.productId || !item.quantity) continue;
        if (item.unitId) {
          // IMEI-tracked handset: restore the exact unit to stock (not batch/pack math).
          restoreProductUnit(db, item.unitId);
        } else if (batchMode && Array.isArray(item.batchAllocations) && item.batchAllocations.length > 0) {
          restoreBatchAllocations(db, item.batchAllocations, item.productId);
        } else if (batchMode) {
          restoreSaleReturn(db, item, item.quantity);
        } else {
          const productRow = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
          const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
          const saleUnit = pickSaleUnit(item, productRow);
          if (pack > 1) {
            const tablets = saleQtyToTablets(item.quantity, saleUnit, pack);
            restoreTabletsToProduct(db, item.productId, tablets, pack);
          } else {
            db.prepare(
              "UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?"
            ).run(item.quantity, item.productId);
          }
        }
        productIds.push(item.productId);
      }
      db.prepare('DELETE FROM invoices WHERE id = ?').run(id);
    });
    tx();

    const uniqueIds = [...new Set(productIds)];
    const products = uniqueIds
      .map((pid) => db.prepare('SELECT * FROM products WHERE id = ?').get(pid))
      .filter(Boolean)
      .map((p) => stripProduct(mapProduct(p), req.perms));

    writeAudit(db, req, {
      action: 'delete',
      entity: 'invoice',
      entityId: id,
      summary: `Deleted sale ${invoice.invoice_number}`,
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
function getReturnedQtyMaps(invoiceId) {
  const rows = db.prepare('SELECT items FROM returns WHERE invoice_id = ?').all(invoiceId);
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
function getReturnedQtyByInvoice(invoiceId, soldItemsRaw) {
  const soldItems = ensureSoldLineIds(
    soldItemsRaw ||
      (() => {
        const inv = db.prepare('SELECT items FROM invoices WHERE id = ?').get(invoiceId);
        return JSON.parse(inv?.items || '[]');
      })()
  );
  const maps = getReturnedQtyMaps(invoiceId);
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
app.get('/api/returns/invoice/:invoiceId', attachUser, (req, res) => {
  try {
    if (
      !canAccessPage(req.perms, 'returns') &&
      !canPerformAction(req.perms, 'returns.create') &&
      !canAccessPage(req.perms, 'invoices')
    ) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const invoiceId = req.params.invoiceId;
    const invoice = db.prepare('SELECT items FROM invoices WHERE id = ?').get(invoiceId);
    const soldItems = ensureSoldLineIds(JSON.parse(invoice?.items || '[]'));
    const rows = db
      .prepare('SELECT * FROM returns WHERE invoice_id = ? ORDER BY created_at DESC')
      .all(invoiceId);
    const returns = rows.map((r) => formatReturn(r, req.perms)).filter(Boolean);
    const returned = getReturnedQtyByInvoice(invoiceId, soldItems);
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
app.get('/api/returns', attachUser, requirePage('returns', 'pos', 'analytics'), (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const invoiceId = String(req.query.invoiceId || '').trim();
    const limitRaw = parseInt(String(req.query.limit || ''), 10);
    const offsetRaw = parseInt(String(req.query.offset || ''), 10);
    const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
    const paged = limit > 0 || String(req.query.paged || '') === '1';

    const where = [];
    const params = [];
    if (invoiceId) {
      where.push('invoice_id = ?');
      params.push(invoiceId);
    }
    if (q) {
      where.push(
        `(return_number LIKE ? COLLATE NOCASE OR invoice_number LIKE ? COLLATE NOCASE OR customer_name LIKE ? COLLATE NOCASE OR IFNULL(notes,'') LIKE ? COLLATE NOCASE)`
      );
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = 'ORDER BY created_at DESC';

    if (!paged) {
      // Legacy shape for POSContext preload — capped so history can't unbounded-load.
      const UNPAGED_CAP = Math.min(5000, Math.max(1, Number(req.query.limit) || 2000));
      const rows = db
        .prepare(`SELECT * FROM returns ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
        .all(...params, UNPAGED_CAP, offset);
      return res.json(rows.map((r) => formatReturn(r, req.perms)));
    }

    const aggregates = db
      .prepare(
        `SELECT COUNT(*) AS count,
                COALESCE(SUM(total), 0) AS refund,
                COALESCE(SUM(json_array_length(items)), 0) AS lines
         FROM returns ${whereSql}`
      )
      .get(...params);
    const rows = db
      .prepare(`SELECT * FROM returns ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
      .all(...params, limit || 50, offset);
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
app.post('/api/returns', attachUser, requireAction('returns.create'), (req, res) => {
  try {
    const { invoiceId, items, notes } = req.body;

    if (!invoiceId || !items?.length) {
      return res.status(400).json({ error: 'Invoice and at least one item are required' });
    }

    const shopTzForClose = readShopTimezone(db);
    const todayBusinessDate = toDateKeyInTz(new Date().toISOString(), shopTzForClose);
    if (isBusinessDateClosed(todayBusinessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot save: ${todayBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    const soldItems = ensureSoldLineIds(JSON.parse(invoice.items || '[]'));
    const batchMode = isBatchInventoryEnabled(db);
    const id = uuidv4();

    const tx = db.transaction(() => {
      // Re-validate returnable qty inside the TX so two concurrent returns
      // cannot both pass the same stale maxReturn check.
      const returnedMaps = getReturnedQtyMaps(invoiceId);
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
          unitId: sold.unitId,
          // Exact restore slices filled below after restoreSaleReturn.
          batchAllocations: undefined,
          _alreadyReturned: alreadyReturned,
          _sold: sold,
        });
      }

      const subtotal = returnItems.reduce((sum, i) => sum + i.total, 0);
      const priorDisc =
        db
          .prepare(
            `SELECT COALESCE(SUM(COALESCE(discount, 0)), 0) AS t FROM returns WHERE invoice_id = ?`
          )
          .get(invoiceId)?.t || 0;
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

      const returnNumber = nextPrefixedNumber(db, 'returns', 'return_number', 'RET');

      for (const item of returnItems) {
        const sold = item._sold;
        const already = item._alreadyReturned || 0;
        if (sold?.unitId) {
          // IMEI-tracked handset: restore the exact unit to stock (not batch/pack math).
          restoreProductUnit(db, sold.unitId);
          item.batchAllocations = [];
        } else if (batchMode && sold) {
          item.batchAllocations = restoreSaleReturn(db, sold, item.quantity, already);
        } else {
          const productRow = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
          const pack = resolveUnitsPerPack(productRow) || Number(sold?.unitsPerPack) || 0;
          const saleUnit = pickSaleUnit(sold || item, productRow);
          if (pack > 1) {
            const tablets = saleQtyToTablets(item.quantity, saleUnit, pack);
            restoreTabletsToProduct(db, item.productId, tablets, pack);
          } else {
            db.prepare("UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?").run(
              item.quantity,
              item.productId
            );
          }
          item.batchAllocations = [];
        }
        delete item._sold;
        delete item._alreadyReturned;
      }

      db.prepare(
        `INSERT INTO returns (id, return_number, invoice_id, invoice_number, customer_id, customer_name, items, subtotal, discount, tax, total, profit_reversed, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        returnNumber,
        invoiceId,
        invoice.invoice_number,
        invoice.customer_id,
        invoice.customer_name,
        JSON.stringify(returnItems),
        subtotal,
        discount,
        tax,
        total,
        profitReversed,
        notes || null
      );

      return returnNumber;
    });
    const returnNumber = tx();

    const row = db.prepare('SELECT * FROM returns WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'create',
      entity: 'return',
      entityId: id,
      summary: `Return ${returnNumber} for ${invoice.invoice_number}`,
    });
    res.status(201).json(formatReturn(row, req.perms));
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
app.delete('/api/returns/:id', attachUser, requireAction('returns.delete'), (req, res) => {
  try {
    const { id } = req.params;
    const row = db.prepare('SELECT items, return_number, created_at FROM returns WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ error: 'Return not found' });
    }

    const shopTz = readShopTimezone(db);
    const businessDate = toDateKeyInTz(row.created_at, shopTz);
    if (isBusinessDateClosed(businessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot delete: ${businessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    const items = JSON.parse(row.items || '[]');
    const batchMode = isBatchInventoryEnabled(db);
    const tx = db.transaction(() => {
      for (const item of items) {
        if (item.unitId) {
          // IMEI-tracked handset: mark the exact unit sold again (reverse of the return restore).
          const unit = db.prepare('SELECT * FROM product_units WHERE id = ?').get(item.unitId);
          if (unit && unit.status !== 'sold') {
            db.prepare(
              `UPDATE product_units SET status = 'sold', sold_at = datetime('now') WHERE id = ?`
            ).run(item.unitId);
            syncProductStockFromUnits(db, item.productId);
          }
          continue;
        }

        const productRow = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
        const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
        const saleUnit = pickSaleUnit(item, productRow);
        const storedAllocs = Array.isArray(item.batchAllocations) ? item.batchAllocations : [];

        if (batchMode && storedAllocs.length > 0) {
          deductStoredAllocations(db, storedAllocs, item.productId);
          continue;
        }

        if (pack > 1) {
          const tablets = saleQtyToTablets(item.quantity, saleUnit, pack);
          if (batchMode) {
            try {
              deductTabletsFefo(db, item.productId, tablets, pack);
              syncProductFromBatches(db, item.productId);
            } catch {
              deductTabletsFromProduct(db, productRow, tablets, pack);
            }
          } else {
            deductTabletsFromProduct(db, productRow, tablets, pack);
          }
        } else if (batchMode) {
          try {
            deductFefo(db, item.productId, item.quantity);
          } catch {
            const result = db
              .prepare("UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ? AND stock >= ?")
              .run(item.quantity, item.productId, item.quantity);
            if (result.changes === 0) {
              throw new Error(`Insufficient stock to reverse return for "${item.productName || item.productId}" — stock was reduced elsewhere since this return was made.`);
            }
          }
        } else {
          const result = db
            .prepare("UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ? AND stock >= ?")
            .run(item.quantity, item.productId, item.quantity);
          if (result.changes === 0) {
            throw new Error(`Insufficient stock to reverse return for "${item.productName || item.productId}" — stock was reduced elsewhere since this return was made.`);
          }
        }
      }

      db.prepare('DELETE FROM returns WHERE id = ?').run(id);
    });
    tx();

    writeAudit(db, req, {
      action: 'delete',
      entity: 'return',
      entityId: id,
      summary: `Deleted return ${row.return_number}`,
    });
    res.json({ message: 'Return deleted successfully' });
  } catch (error) {
    const status = /insufficient stock/i.test(error.message) ? 400 : 500;
    res.status(status).json({ error: error.message });
  }
});

// ===================== SETTINGS ROUTES =====================

// Get invoice settings
app.get('/api/settings/invoice', attachUser, (req, res) => {
  try {
    let settings = db.prepare('SELECT * FROM invoice_settings LIMIT 1').get();
    if (!settings) {
      const type = normalizeShopType(DEFAULT_SHOP_TYPE);
      const templateConfig = {
        ...getShopTypeDefaults(type),
        currencySymbol: 'Rs',
        timezone: 'Asia/Karachi',
      };
      const id = uuidv4();
      db.prepare(
        `INSERT INTO invoice_settings
         (id, company_name, address, phone, email, footer_text, template_config, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
      ).run(
        id,
        'My Shop',
        '',
        '',
        '',
        'Thank you for your business!',
        JSON.stringify(templateConfig)
      );
      settings = db.prepare('SELECT * FROM invoice_settings WHERE id = ?').get(id);
    }
    let templateConfig = {};
    if (settings.template_config) {
      try {
        templateConfig = JSON.parse(settings.template_config);
      } catch {
        templateConfig = {};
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
app.post('/api/auth/verify-manager-pin', attachUser, (req, res) => {
  try {
    const userId = req.user?.id || 'anon';
    const result = attemptManagerPin(db, readTemplateConfig, req.body?.pin, userId);
    if (!result.ok) {
      if (result.locked && result.fails) {
        writeAudit(db, req, {
          action: 'auth.manager_pin_lock',
          entity: 'auth',
          entityId: userId,
          summary: 'Manager PIN locked after repeated failures',
          meta: { fails: result.fails, lockMs: 5 * 60 * 1000 },
        });
      } else if (result.status === 403) {
        writeAudit(db, req, {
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

app.put('/api/settings/invoice/:id', attachUser, requirePage('settings', 'templates'), (req, res) => {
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

    const canEditSettings = req.user.role === 'admin' || canAccessPage(req.perms, 'settings');
    if (templateConfig && typeof templateConfig === 'object' && !canEditSettings) {
      for (const field of SETTINGS_ONLY_TEMPLATE_FIELDS) {
        delete templateConfig[field];
      }
    }

    let templateJson;
    if (templateConfig !== undefined) {
      const existingRow = db.prepare('SELECT template_config FROM invoice_settings WHERE id = ?').get(id);
      let existingTpl = {};
      if (existingRow?.template_config) {
        try {
          existingTpl = JSON.parse(existingRow.template_config);
        } catch {
          existingTpl = {};
        }
      }
      const sanitized = sanitizeTemplateConfig(templateConfig) || {};
      const merged = applyManagerPinToTemplate(
        { ...existingTpl, ...sanitized },
        {
          managerPin: templateConfig?.managerPin,
          clearManagerPin: templateConfig?.clearManagerPin,
        }
      );
      templateJson = JSON.stringify(merged);
    }

    // Only touch columns actually present in the request — callers like the
    // Settings page send just `{ templateConfig }`, and binding `undefined` for
    // the rest would null out (or fail to bind) the shop's company details.
    const setClauses = [];
    const setParams = [];
    if (companyName !== undefined) {
      setClauses.push('company_name = ?');
      setParams.push(companyName);
    }
    if (address !== undefined) {
      setClauses.push('address = ?');
      setParams.push(address);
    }
    if (phone !== undefined) {
      setClauses.push('phone = ?');
      setParams.push(phone);
    }
    if (email !== undefined) {
      setClauses.push('email = ?');
      setParams.push(email);
    }
    if (footerText !== undefined) {
      setClauses.push('footer_text = ?');
      setParams.push(footerText);
    }
    if (templateJson !== undefined) {
      setClauses.push('template_config = ?');
      setParams.push(templateJson);
    }
    setClauses.push("updated_at = datetime('now')");
    db.prepare(`UPDATE invoice_settings SET ${setClauses.join(', ')} WHERE id = ?`).run(
      ...setParams,
      id
    );

    const settings = db.prepare('SELECT * FROM invoice_settings WHERE id = ?').get(id);
    let parsedTemplate = {};
    if (settings.template_config) {
      try {
        parsedTemplate = JSON.parse(settings.template_config);
      } catch {
        parsedTemplate = {};
      }
    }
    writeAudit(db, req, {
      action: 'update',
      entity: 'invoice_settings',
      entityId: id,
      summary: 'Saved invoice settings',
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
app.get('/api/settings/about', attachUser, (req, res) => {
  try {
    const settings = db.prepare('SELECT * FROM about_settings LIMIT 1').get();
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
app.put('/api/settings/about/:id', attachUser, requirePage('settings', 'templates'), (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM about_settings WHERE id = ?').get(id);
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

    db.prepare(
      "UPDATE about_settings SET logo_url = ?, company_description = ?, additional_info = ?, developer_footer_html = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(logoUrl ?? null, companyDescription ?? null, additionalInfo ?? null, developerFooterHtml ?? null, id);

    const settings = db.prepare('SELECT * FROM about_settings WHERE id = ?').get(id);
    writeAudit(db, req, {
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

app.post('/api/settings/about/logo', attachUser, requirePage('settings', 'templates'), (req, res) => {
  try {
    const { buffer, mime } = parseLogoUploadBody(req.body || {});
    saveLogoFile(dataDir, buffer, mime);
    const settings = db.prepare('SELECT * FROM about_settings LIMIT 1').get();
    if (!settings) {
      return res.status(404).json({ error: 'About settings not found' });
    }
    db.prepare(
      "UPDATE about_settings SET logo_url = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(UPLOADED_LOGO_URL, settings.id);
    writeAudit(db, req, {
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

app.delete('/api/settings/about/logo', attachUser, requirePage('settings', 'templates'), (req, res) => {
  try {
    deleteLogoFile(dataDir);
    const settings = db.prepare('SELECT * FROM about_settings LIMIT 1').get();
    if (settings) {
      const stored = settings.logo_url;
      if (stored === UPLOADED_LOGO_URL || String(stored || '').startsWith(`${UPLOADED_LOGO_URL}?`)) {
        db.prepare(
          "UPDATE about_settings SET logo_url = NULL, updated_at = datetime('now') WHERE id = ?"
        ).run(settings.id);
      }
    }
    writeAudit(db, req, {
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

function customerCreditBalance(customerId) {
  return calcCustomerCreditBalance(db, customerId);
}

app.get('/api/credit/balances', attachUser, requirePage('credit'), (req, res) => {
  try {
    const customers = db.prepare('SELECT * FROM customers ORDER BY name ASC').all();
    const rows = customers
      .map((c) => {
        const opening = Number(c.opening_balance) || 0;
        const creditSales = customerCreditSales(db, c.id);
        const creditReturns = customerCreditReturns(db, c.id);
        const payments =
          db
            .prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM credit_payments WHERE customer_id = ?`)
            .get(c.id)?.total || 0;
        // Same formula as customerCreditBalance() — computed inline from the values above
        // instead of calling it again, which would re-run all of these same queries.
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

app.get('/api/credit/ledger/:customerId', attachUser, requirePage('credit'), (req, res) => {
  try {
    const { customerId } = req.params;
    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const invoices = db
      .prepare(`SELECT * FROM invoices WHERE customer_id = ? ORDER BY created_at ASC`)
      .all(customerId)
      .filter((inv) => invoiceCreditPortion(inv) > 0);

    const returns = db
      .prepare(
        `SELECT r.*, i.total as invoice_total, i.credit_amount, i.payment_method,
                i.cash_amount, i.card_amount, i.bank_amount, i.cheque_amount,
                i.jazzcash_amount, i.easypaisa_amount
         FROM returns r
         INNER JOIN invoices i ON i.id = r.invoice_id
         WHERE i.customer_id = ?
         ORDER BY r.created_at ASC`
      )
      .all(customerId);

    const payments = db
      .prepare(`SELECT * FROM credit_payments WHERE customer_id = ? ORDER BY created_at ASC`)
      .all(customerId);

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
      const gross = saleReturnGross(db, ret);
      const creditRefund = Math.round(gross * Math.min(1, credit / invTotal) * 100) / 100;
      if (creditRefund <= 0) continue;
      entries.push({
        id: `ret-${ret.id}`,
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
      balance: customerCreditBalance(customerId),
      entries: withBalance,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/credit/payments', attachUser, requireAction('credit.pay'), (req, res) => {
  try {
    const { customerId, amount, method, notes } = req.body;
    if (!customerId) return res.status(400).json({ error: 'Customer required' });

    const shopTzForClose = readShopTimezone(db);
    const todayBusinessDate = toDateKeyInTz(new Date().toISOString(), shopTzForClose);
    if (isBusinessDateClosed(todayBusinessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot save: ${todayBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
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
    const tx = db.transaction(() => {
      const balance = customerCreditBalance(customerId);
      if (!(balance > 0.001)) {
        throw new Error('No outstanding credit balance to collect');
      }
      if (payAmount > balance + 0.001) {
        throw new Error(`Payment exceeds balance (${balance.toFixed(2)})`);
      }
      paymentNumber = nextPrefixedNumber(db, 'credit_payments', 'payment_number', 'CRP');
      db.prepare(
        `INSERT INTO credit_payments (id, payment_number, customer_id, customer_name, amount, method, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        paymentNumber,
        customerId,
        customer.name,
        Math.round(payAmount * 100) / 100,
        payMethod,
        notes?.trim() || null
      );
    });
    tx();

    writeAudit(db, req, {
      action: 'create',
      entity: 'credit_payment',
      entityId: id,
      summary: `Credit payment ${paymentNumber} for ${customer.name}: ${payAmount} (${payMethod})`,
      meta: { amount: payAmount, method: payMethod },
    });
    res.status(201).json(mapCreditPayment(db.prepare('SELECT * FROM credit_payments WHERE id = ?').get(id)));
  } catch (error) {
    const status = /balance|outstanding|closed business day/i.test(error.message) ? 400 : 500;
    res.status(status).json({ error: error.message });
  }
});

app.delete('/api/credit/payments/:id', attachUser, requireAction('credit.deletePayment'), (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM credit_payments WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Payment not found' });

    const shopTz = readShopTimezone(db);
    const businessDate = toDateKeyInTz(existing.created_at, shopTz);
    if (isBusinessDateClosed(businessDate) && req.user.role !== 'admin') {
      return res.status(400).json({
        error: `Cannot delete: ${businessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
      });
    }

    db.prepare('DELETE FROM credit_payments WHERE id = ?').run(req.params.id);
    writeAudit(db, req, {
      action: 'delete',
      entity: 'credit_payment',
      entityId: req.params.id,
      summary: `Deleted credit payment ${existing.payment_number}`,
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

function buildDaySummary(businessDate, timeZone = 'Asia/Karachi') {
  const { clauses, params } = shopRangeWhereSql(businessDate, businessDate, timeZone, 'created_at');
  const whereSql = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const invoices = db.prepare(`SELECT * FROM invoices ${whereSql}`).all(...params);
  const returns = db.prepare(`SELECT * FROM returns ${whereSql}`).all(...params);
  const purchases = db.prepare(`SELECT * FROM purchases ${whereSql}`).all(...params);
  const creditPayments = db.prepare(`SELECT * FROM credit_payments ${whereSql}`).all(...params);
  let supplierPayments = [];
  try {
    supplierPayments = db.prepare(`SELECT * FROM supplier_payments ${whereSql}`).all(...params);
  } catch {
    supplierPayments = [];
  }
  let expenses = [];
  try {
    expenses = db.prepare('SELECT * FROM expenses').all();
  } catch {
    expenses = [];
  }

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
    return s + saleReturnGross(db, r);
  }, 0);
  profitTotal = Math.round((profitTotal - profitReversedTotal) * 100) / 100;

  // Drawer cash-out from returns = share of original invoice paid in cash (not full credit/card returns)
  const invoiceById = new Map(dayInvoices.map((i) => [i.id, i]));
  let returnsCashTotal = 0;
  for (const ret of dayReturns) {
    const retTotal = saleReturnGross(db, ret);
    if (retTotal <= 0) continue;
    let inv = invoiceById.get(ret.invoice_id);
    if (!inv && ret.invoice_id) {
      inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(ret.invoice_id);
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
  const purchaseCashPaid = dayPurchases.reduce((s, p) => {
    const paid = Number(p.paid_amount) || 0;
    if (!(paid > 0)) return s;
    // Only bill-time cash hits the drawer (card/bank paid-at-bill excluded)
    if (normalizePurchasePayMethod(p.pay_method) !== 'cash') return s;
    const allocated = p.supplier_id ? allocatedToPurchase(db, p.id, p.supplier_id) : 0;
    return s + Math.max(0, paid - allocated);
  }, 0);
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

app.get('/api/day-close/summary', attachUser, requirePage('dayClose'), (req, res) => {
  try {
    const timeZone =
      typeof req.query.tz === 'string' && req.query.tz.trim()
        ? req.query.tz.trim()
        : readShopTimezone(db);
    const businessDate =
      typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? req.query.date
        : toDateKeyInTz(new Date(), timeZone);

    const summary = buildDaySummary(businessDate, timeZone);
    const closed = db.prepare('SELECT * FROM day_closes WHERE business_date = ?').get(businessDate);
    res.json({
      ...summary,
      closed: closed ? mapDayClose(closed) : null,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/day-closes', attachUser, requirePage('dayClose'), (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM day_closes ORDER BY business_date DESC').all();
    res.json(rows.map(mapDayClose));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/day-closes/:date', attachUser, (req, res) => {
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
    const row = db.prepare('SELECT * FROM day_closes WHERE business_date = ?').get(req.params.date);
    if (!row) return res.json({ closed: false });
    res.json({ closed: true, ...mapDayClose(row) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/day-closes', attachUser, requireAction('dayClose.close'), (req, res) => {
  try {
    const timeZone =
      typeof req.body.timeZone === 'string' && req.body.timeZone.trim()
        ? req.body.timeZone.trim()
        : readShopTimezone(db);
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

    const existing = db.prepare('SELECT * FROM day_closes WHERE business_date = ?').get(businessDate);
    if (existing) {
      return res.status(400).json({ error: `Day ${businessDate} is already closed` });
    }

    const summary = buildDaySummary(businessDate, timeZone);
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
    try {
      db.prepare(
        `INSERT INTO day_closes (id, business_date, summary, opening_cash, closing_cash, notes, closed_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(id, businessDate, JSON.stringify(summary), openingCash, closingCash, notes, closedBy);
    } catch (err) {
      if (String(err?.message || '').includes('UNIQUE')) {
        return res.status(400).json({ error: `Day ${businessDate} is already closed` });
      }
      throw err;
    }

    writeAudit(db, req, {
      action: 'create',
      entity: 'day_close',
      entityId: id,
      summary: `Closed day ${businessDate}`,
    });
    res.status(201).json(mapDayClose(db.prepare('SELECT * FROM day_closes WHERE id = ?').get(id)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/day-closes/:id', attachUser, requireAction('dayClose.reopen'), (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM day_closes WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Day close not found' });
    db.prepare('DELETE FROM day_closes WHERE id = ?').run(req.params.id);
    writeAudit(db, req, {
      action: 'delete',
      entity: 'day_close',
      entityId: req.params.id,
      summary: `Reopened day ${existing.business_date}`,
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

// Held / parked POS bills (SQLite — survives restart)
app.get('/api/held-bills', attachUser, requirePage('pos'), (req, res) => {
  try {
    const isAdminUser = req.user?.role === 'admin';
    const rows = isAdminUser
      ? db.prepare('SELECT * FROM held_bills ORDER BY held_at DESC LIMIT 50').all()
      : db
          .prepare(
            'SELECT * FROM held_bills WHERE created_by = ? ORDER BY held_at DESC LIMIT 50'
          )
          .all(req.user.id);
    res.json(rows.map(mapHeldBill));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/held-bills', attachUser, requirePage('pos'), (req, res) => {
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

    db.prepare(
      `INSERT INTO held_bills (
        id, label, customer_id, customer_name, items, discount,
        price_mode, subtotal, salesman, held_at, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      typeof label === 'string' && label.trim() ? label.trim() : null,
      customerId && customerId !== 'walk-in' ? customerId : null,
      customerName || 'Walk-in Customer',
      itemsPayload,
      Math.max(0, Number(discount) || 0),
      mode,
      Math.max(0, Number(subtotal) || 0),
      typeof salesman === 'string' ? salesman.trim() : '',
      heldAt,
      req.user?.id || null
    );

    const row = db.prepare('SELECT * FROM held_bills WHERE id = ?').get(id);
    res.status(201).json(mapHeldBill(row));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.patch('/api/held-bills/:id', attachUser, requirePage('pos'), (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM held_bills WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Held bill not found' });
    }

    const label =
      typeof req.body.label === 'string'
        ? req.body.label.trim() || null
        : existing.label;

    db.prepare('UPDATE held_bills SET label = ? WHERE id = ?').run(label, id);
    const row = db.prepare('SELECT * FROM held_bills WHERE id = ?').get(id);
    res.json(mapHeldBill(row));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/held-bills/:id', attachUser, requirePage('pos'), (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM held_bills WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Held bill not found' });
    }
    const isOwner = existing.created_by && existing.created_by === req.user?.id;
    const isAdminUser = req.user?.role === 'admin';
    if (!isOwner && !isAdminUser) {
      return res.status(403).json({ error: 'You can only delete held bills you created' });
    }
    db.prepare('DELETE FROM held_bills WHERE id = ?').run(id);
    res.json({ message: 'Held bill deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

registerAbuzarRoutes(app, db, {
  attachUser,
  requireAdmin,
  requirePage,
  requireAction,
  canPerformAction,
  uuidv4,
  toDateKeyInTz,
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

// App & database version (desktop updates / support)
app.get('/api/app/info', (req, res) => {
  try {
    const schemaRow = db.prepare('SELECT version FROM schema_version ORDER BY id DESC LIMIT 1').get();
    res.json({
      appVersion: APP_VERSION,
      schemaVersion: schemaRow?.version ?? CURRENT_SCHEMA_VERSION,
      targetSchemaVersion: CURRENT_SCHEMA_VERSION,
      isDesktop: process.env.IS_DESKTOP === '1',
      dataDir,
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
  initializeDatabase();
} catch (err) {
  console.error('Database initialization failed:', err);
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
