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
import { importProductsCsv } from './productImport.js';
import {
  resolveUnitsPerPack,
  isLooseCapableProduct,
  saleQtyToTablets,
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
import { getShopTypeDefaults, normalizeShopType } from './shopType.js';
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
  syncProductFromBatches,
  readTemplateConfig,
  restoreSaleReturn,
  applyStockDeltaBatchMode,
} from './batchInventory.js';
import { getDefaultReorderLevel } from './stockAlerts.js';
import {
  verifyManagerPin,
  publicTemplateConfig,
  applyManagerPinToTemplate,
  isManagerPinConfigured,
} from './managerPin.js';
import { validateSaleItemExpiry, describeExpiryOverrideItem } from './saleExpiry.js';
import {
  clearDemoCatalog,
  refuseLiveCreateIfDemoLoaded,
  getDemoStatus,
  isDemoCustomerPayload,
  isDemoProductPayload,
  isDemoSupplierPayload,
  seedDemoCatalog,
} from './demoSeed.js';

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

// Desktop: block /api/* until Electron writes a valid HMAC license-gate.json
app.use('/api', createLicenseMiddleware(dataDir));

// Initialize SQLite database
const dbPath = path.join(dataDir, 'pos.db');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

function initializeDatabase() {
  runMigrations(db, dbPath);
  console.log('Database ready:', dbPath);
}

const { attachUser, requireAdmin, requirePage, requireAction, requireSelfOrAdmin } =
  createAuthMiddleware(db);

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

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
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

    const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existingUser) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    const id = uuidv4();
    const { hash: passwordHash, salt: passwordSalt } = hashPassword(password);

    db.prepare(
      'INSERT INTO users (id, email, password_hash, password_salt, full_name, role) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, email, passwordHash, passwordSalt, fullName, role);

    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    const session = createSession(id);
    writeAudit(db, { user: created }, {
      action: 'create',
      entity: 'user',
      entityId: id,
      summary: `Created user ${email} (${role})`,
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

/**
 * First-run setup: create admin + shop profile + optional demo catalog.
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
      shopType = 'general',
      loadDemo = true,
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

    const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existingUser) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    const id = uuidv4();
    const { hash: passwordHash, salt: passwordSalt } = hashPassword(password);

    const apply = db.transaction(() => {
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

      let demo = null;
      if (loadDemo) {
        demo = seedDemoCatalog(db);
      }
      return demo;
    });

    const demo = apply();
    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    const session = createSession(id);
    writeAudit(db, { user: created }, {
      action: 'create',
      entity: 'user',
      entityId: id,
      summary: `First-run setup: admin ${email}${loadDemo ? ' + demo catalog' : ''}`,
    });

    res.status(201).json({
      user: formatUser(created),
      token: session.token,
      expiresAt: session.expiresAt,
      loginAt: session.createdAt,
      demo,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/demo/status', attachUser, requireAdmin, (req, res) => {
  try {
    res.json(getDemoStatus(db));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/demo/seed', attachUser, requireAdmin, (req, res) => {
  try {
    const result = seedDemoCatalog(db);
    if (result.refused) {
      return res.status(400).json({
        code: 'LIVE_DATA_BLOCKS_DEMO',
        error: result.reason || 'Demo seed blocked',
        ...result,
      });
    }
    writeAudit(db, req, {
      action: 'create',
      entity: 'demo_catalog',
      summary: result.alreadyLoaded ? 'Demo catalog already present' : 'Loaded demo catalog',
      meta: result,
    });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/demo/clear', attachUser, requireAdmin, (req, res) => {
  try {
    const result = clearDemoCatalog(db);
    if (!result.cleared && result.reason && result.reason !== 'No demo data loaded') {
      return res.status(400).json({ error: result.reason, ...result });
    }
    writeAudit(db, req, {
      action: 'delete',
      entity: 'demo_catalog',
      summary: result.cleared ? 'Cleared demo catalog' : result.reason || 'Clear demo',
      meta: result,
    });
    res.json(result);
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

    if (currentPassword) {
      const isValid = user.password_salt
        ? verifyPassword(currentPassword, user.password_hash, user.password_salt)
        : legacyVerify(currentPassword) === user.password_hash;
      if (!isValid) {
        return res.status(401).json({ error: 'Current password is incorrect' });
      }
    }

    const { hash: passwordHash, salt: passwordSalt } = hashPassword(newPassword);
    db.prepare(
      "UPDATE users SET password_hash = ?, password_salt = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(passwordHash, passwordSalt, userId);

    // Drop other devices' sessions; keep this request's session valid
    revokeUserSessions(userId, req.sessionToken || null);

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

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    res.json(formatUser(updated));
  } catch (error) {
    const status = error?.statusCode === 400 ? 400 : 500;
    res.status(status).json({ error: error.message });
  }
});

// Delete user
app.delete('/api/users/:id', attachUser, requireAdmin, (req, res) => {
  try {
    revokeUserSessions(req.params.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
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
    description: p.description,
    batchNo: p.batch_no || '',
    expiryDate: p.expiry_date || null,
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
          OR IFNULL(pack_size,'') LIKE ? COLLATE NOCASE)`
      );
      const like = `%${q}%`;
      params.push(like, like, like, like, like, like, like);
    }
    if (category && category !== 'all') {
      where.push(`category = ? COLLATE NOCASE`);
      params.push(category);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = 'ORDER BY created_at DESC';

    if (!paged) {
      const products = db.prepare(`SELECT * FROM products ${whereSql} ${orderSql}`).all(...params);
      return res.json(products.map(mapProduct));
    }

    const total = db.prepare(`SELECT COUNT(*) AS c FROM products ${whereSql}`).get(...params).c;
    const products = db
      .prepare(`SELECT * FROM products ${whereSql} ${orderSql} LIMIT ? OFFSET ?`)
      .all(...params, limit || 100, offset);
    res.json({ items: products.map(mapProduct), total, limit: limit || 100, offset });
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
    res.json(mapProduct(product));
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
    const costVal = Number(costPrice) || 0;
    const sellVal = Number(sellingPrice) || 0;
    const wholeVal = Number(wholesalePrice) || 0;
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

    const batchMode = isBatchInventoryEnabled(db);
    if (batchMode && (stockVal > 0 || looseQtyVal > 0) && !expiryDate) {
      return res.status(400).json({
        error: 'Expiry date is required when batch tracking is on and opening stock is entered.',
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

    const demoBlock = refuseLiveCreateIfDemoLoaded(
      db,
      isDemoProductPayload({ name: nameVal, sku: skuVal, description })
    );
    if (demoBlock) {
      return res.status(409).json(demoBlock);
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
          category, description, batch_no, expiry_date
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
        description || null,
        batchNo || '',
        expiryDate || null
      );

      if (batchMode && (stockVal > 0 || looseQtyVal > 0)) {
        addBatchStock(db, {
          productId: id,
          batchNo: batchNo || '',
          expiryDate: expiryDate || null,
          quantity: stockVal,
          looseQty: looseQtyVal,
          costPrice: costVal,
        });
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

    res.status(201).json(mapProduct(product));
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
    const hasBatches =
      batchMode && getProductBatches(db, id).length > 0;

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
    if (hasBatches) {
      unitsPerPackPick = Number(existing.units_per_pack) || 0;
      if (
        req.body.unitsPerPack !== undefined &&
        Math.floor(Number(req.body.unitsPerPack) || 0) !== unitsPerPackPick &&
        Math.floor(Number(req.body.unitsPerPack) || 0) > 1
      ) {
        return res.status(400).json({
          error: 'Cannot change tablets per strip while batch stock exists. Use Stock Adjust.',
        });
      }
      if (req.body.unit !== undefined && String(req.body.unit) !== String(existing.unit)) {
        return res.status(400).json({
          error: 'Cannot change unit while batch stock exists.',
        });
      }
    }
    const costPrice = pick('costPrice', 'cost_price');
    const sellingPrice = pick('sellingPrice', 'selling_price');
    const wholesalePrice = pick('wholesalePrice', 'wholesale_price');
    const reorderLevel = pick('reorderLevel', 'reorder_level');
    const maxStock = pick('maxStock', 'max_stock');
    const category = pick('category');
    const description = pick('description');

    /** When batches exist, stock/batch qty is managed via Purchases & Stock Adjust — not item master. */
    const looseQty = hasBatches
      ? existing.loose_qty
      : req.body.looseQty !== undefined
        ? Math.max(0, Number(req.body.looseQty) || 0)
        : existing.loose_qty;
    const stock = hasBatches ? existing.stock : pick('stock');
    const batchNo = hasBatches ? existing.batch_no : pick('batchNo', 'batch_no');
    const expiryDate = hasBatches
      ? existing.expiry_date
      : req.body.expiryDate !== undefined
        ? req.body.expiryDate || null
        : existing.expiry_date;

    if (sku) {
      const existingSku = db.prepare('SELECT id FROM products WHERE sku = ? AND id != ?').get(sku, id);
      if (existingSku) {
        return res.status(400).json({ error: 'Item code already exists' });
      }
    }

    const unitLower = String(unit || existing.unit || '').toLowerCase();
    const stripLike = unitLower === 'strip' || unitLower === 'tablet' || unitLower === 'loose';
    if (stripLike && unitsPerPackPick < 2) {
      return res.status(400).json({
        error: 'Tablets per strip is required for Strip / Tablet items (e.g. 10).',
      });
    }

    if (unitsPerPackPick > 1 && looseQty >= unitsPerPackPick) {
      return res.status(400).json({
        error: `Loose tablets must be less than ${unitsPerPackPick} (tablets per strip).`,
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
        category = ?, description = ?, batch_no = ?, expiry_date = ?,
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
      unitsPerPackPick > 1 ? unitsPerPackPick : 0,
      looseQty,
      costPrice,
      sellingPrice,
      wholesalePrice ?? 0,
      stock,
      reorderLevel ?? existing.reorder_level ?? getDefaultReorderLevel(db),
      maxStock ?? 0,
      category,
      description,
      batchNo || '',
      expiryDate,
      id
    );

    if (batchMode && !hasBatches) {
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

    syncProductUnitsPerPack(db, id);
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'update',
      entity: 'product',
      entityId: id,
      summary: `Updated product ${product.name} (${product.sku})`,
    });
    res.json(mapProduct(product));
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
    res.json(getProductBatches(db, req.params.id));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Bulk import products from CSV (medicine master)
app.post('/api/products/import', attachUser, requireAction('products.create'), (req, res) => {
  try {
    const csv = String(req.body?.csv || '');
    if (!csv.trim()) {
      return res.status(400).json({ error: 'CSV content is required' });
    }
    const mode = req.body?.mode === 'create' ? 'create' : 'upsert';
    const result = importProductsCsv(db, csv, { mode, uuidv4, req });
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
    db.prepare('DELETE FROM product_batches WHERE product_id = ?').run(req.params.id);
    try {
      db.prepare('DELETE FROM stock_adjustments WHERE product_id = ?').run(req.params.id);
    } catch {
      /* table may not exist on very old DBs */
    }
    db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
    writeAudit(db, req, {
      action: 'delete',
      entity: 'product',
      entityId: req.params.id,
      summary: existing
        ? `Deleted product ${existing.name} (${existing.sku})`
        : `Deleted product ${req.params.id}`,
    });
    res.json({ message: 'Product deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== SUPPLIER ROUTES =====================

function mapSupplier(s) {
  return {
    id: s.id,
    name: s.name,
    phone: s.phone || '',
    email: s.email || undefined,
    address: s.address || undefined,
    company: s.company || '',
    notes: s.notes || undefined,
    createdAt: s.created_at,
    updatedAt: s.updated_at,
  };
}

app.get('/api/suppliers', attachUser, (req, res) => {
  try {
    if (!canReadSuppliers(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const rows = db.prepare('SELECT * FROM suppliers ORDER BY name ASC').all();
    res.json(rows.map(mapSupplier));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/suppliers', attachUser, requireAction('suppliers.create'), (req, res) => {
  try {
    const { name, phone, email, address, company, notes } = req.body;
    if (!name?.trim() || !phone?.trim()) {
      return res.status(400).json({ error: 'Supplier name and phone are required' });
    }
    const demoBlock = refuseLiveCreateIfDemoLoaded(
      db,
      isDemoSupplierPayload({ name, phone, notes })
    );
    if (demoBlock) {
      return res.status(409).json(demoBlock);
    }
    const id = uuidv4();
    db.prepare(
      `INSERT INTO suppliers (id, name, phone, email, address, company, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      name.trim(),
      phone.trim(),
      email?.trim() || null,
      address?.trim() || null,
      company?.trim() || '',
      notes?.trim() || null
    );
    writeAudit(db, req, {
      action: 'create',
      entity: 'supplier',
      entityId: id,
      summary: `Supplier created: ${name.trim()}`,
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

    const name = req.body.name !== undefined ? req.body.name : existing.name;
    const phone = req.body.phone !== undefined ? req.body.phone : existing.phone;
    const email = req.body.email !== undefined ? req.body.email : existing.email;
    const address = req.body.address !== undefined ? req.body.address : existing.address;
    const company = req.body.company !== undefined ? req.body.company : existing.company;
    const notes = req.body.notes !== undefined ? req.body.notes : existing.notes;

    db.prepare(
      `UPDATE suppliers SET name = ?, phone = ?, email = ?, address = ?, company = ?, notes = ?,
       updated_at = datetime('now') WHERE id = ?`
    ).run(name, phone, email, address, company || '', notes, id);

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
    db.prepare('DELETE FROM suppliers WHERE id = ?').run(req.params.id);
    writeAudit(db, req, {
      action: 'delete',
      entity: 'supplier',
      entityId: req.params.id,
      summary: `Supplier deleted: ${existing?.name || req.params.id}`,
    });
    res.json({ message: 'Supplier deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== PURCHASE ROUTES =====================

function purchasePayStatus(paid, total) {
  const p = Number(paid) || 0;
  const t = Number(total) || 0;
  if (p <= 0) return 'unpaid';
  if (p + 0.001 >= t) return 'paid';
  return 'partial';
}

function mapPurchase(row) {
  const paidAmount = row.paid_amount ?? 0;
  const total = row.total || 0;
  const status = row.status || purchasePayStatus(paidAmount, total);
  return {
    id: row.id,
    purchaseNumber: row.purchase_number,
    supplierId: row.supplier_id || undefined,
    supplierName: row.supplier_name,
    items: JSON.parse(row.items || '[]'),
    subtotal: row.subtotal,
    discount: row.discount,
    total,
    paidAmount,
    balanceDue: Math.max(0, total - paidAmount),
    dueDate: row.due_date || undefined,
    status,
    notes: row.notes || undefined,
    createdAt: row.created_at,
  };
}

app.get('/api/purchases', attachUser, requirePage('purchases'), (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM purchases ORDER BY created_at DESC').all();
    res.json(rows.map(mapPurchase));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/purchases', attachUser, requireAction('purchases.create'), (req, res) => {
  try {
    const {
      supplierId,
      supplierName,
      items,
      subtotal,
      discount,
      total,
      notes,
      paidAmount,
      dueDate,
    } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Add at least one item' });
    }

    const billTotal = Number(total) || 0;
    const paid = Math.min(Math.max(0, Number(paidAmount) || 0), billTotal);
    const status = purchasePayStatus(paid, billTotal);
    const due =
      typeof dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? dueDate : null;

    const normalizedItems = items.map((item) => {
      const ordered = Number(item.quantity) || 0;
      let received =
        item.receivedQty != null && item.receivedQty !== ''
          ? Number(item.receivedQty)
          : ordered;
      if (Number.isNaN(received)) received = ordered;
      received = Math.max(0, Math.min(received, ordered || received));
      return { ...item, quantity: ordered, receivedQty: received };
    });

    const countResult = db.prepare('SELECT COUNT(*) as count FROM purchases').get();
    const purchaseNumber = `PUR-${String(countResult.count + 1).padStart(6, '0')}`;
    const id = uuidv4();
    const batchMode = isBatchInventoryEnabled(db);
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
        if (!product) {
          throw new Error(`Item not found: ${item.productName || item.productId}`);
        }

        const tradePrice = Number(item.tradePrice);
        const nextCost =
          item.updateTradePrice && !Number.isNaN(tradePrice) ? tradePrice : product.cost_price;
        const batchNo = item.batchNo != null && item.batchNo !== '' ? item.batchNo : product.batch_no;
        const expiryDate =
          item.expiryDate != null && item.expiryDate !== '' ? item.expiryDate : product.expiry_date;

        if (batchMode) {
          const batchId = addBatchStock(db, {
            productId: item.productId,
            batchNo,
            expiryDate,
            quantity: qty,
            looseQty,
            costPrice: nextCost,
          });
          if (item.updateTradePrice && !Number.isNaN(tradePrice)) {
            db.prepare(
              `UPDATE products SET cost_price = ?, updated_at = datetime('now') WHERE id = ?`
            ).run(tradePrice, item.productId);
          }
          storedItems.push({ ...item, batchId, looseQty });
        } else {
          const pack = resolveUnitsPerPack(product) || 0;
          if (pack > 1 && looseQty > 0) {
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
          }
          storedItems.push({ ...item, looseQty });
        }
      }

      db.prepare(
        `INSERT INTO purchases (
          id, purchase_number, supplier_id, supplier_name, items, subtotal, discount, total, notes,
          paid_amount, due_date, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        purchaseNumber,
        supplierId || null,
        supplierName || 'Walk-in Supplier',
        JSON.stringify(storedItems),
        subtotal || 0,
        discount || 0,
        billTotal,
        notes || null,
        paid,
        due,
        status
      );
    });

    tx();
    const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'create',
      entity: 'purchase',
      entityId: id,
      summary: `Purchase ${purchaseNumber}`,
    });
    res.status(201).json(mapPurchase(purchase));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/purchases/:id', attachUser, requireAction('purchases.delete'), (req, res) => {
  try {
    const { id } = req.params;
    const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(id);
    if (!purchase) return res.status(404).json({ error: 'Purchase not found' });

    const items = JSON.parse(purchase.items || '[]');
    const batchMode = isBatchInventoryEnabled(db);
    const tx = db.transaction(() => {
      for (const item of items) {
        const qty =
          item.receivedQty != null ? Number(item.receivedQty) || 0 : Number(item.quantity) || 0;
        const looseQty = Math.max(0, Number(item.looseQty) || 0);
        if ((qty <= 0 && looseQty <= 0) || !item.productId) continue;
        const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
        const pack = resolveUnitsPerPack(product) || 0;
        if (batchMode && item.batchId) {
          if (pack > 1) {
            deductTabletsFromBatch(db, item.batchId, qty * pack + looseQty, pack);
            syncProductFromBatches(db, item.productId);
          } else {
            reduceBatchStock(db, item.batchId, qty);
          }
        } else if (pack > 1) {
          deductTabletsFromProduct(db, product, qty * pack + looseQty, pack);
        } else {
          db.prepare(
            `UPDATE products SET stock = MAX(0, stock - ?), updated_at = datetime('now') WHERE id = ?`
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
    res.status(500).json({ error: error.message });
  }
});

// ===================== CUSTOMER ROUTES =====================

function mapCustomerRow(c) {
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    phone: c.phone,
    address: c.address,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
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
    const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
    const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
    const paged = limit > 0 || String(req.query.paged || '') === '1';
    const withStats = paged || String(req.query.stats || '') === '1';

    const where = [];
    const params = [];
    if (q) {
      where.push(
        `(name LIKE ? COLLATE NOCASE OR phone LIKE ? OR IFNULL(email,'') LIKE ? COLLATE NOCASE OR IFNULL(address,'') LIKE ? COLLATE NOCASE)`
      );
      const like = `%${q}%`;
      params.push(like, like, like, like);
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = 'ORDER BY created_at DESC';

    if (!paged) {
      const customers = db.prepare(`SELECT * FROM customers ${whereSql} ${orderSql}`).all(...params);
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
      const row = mapCustomerRow(c);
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

// Create customer
app.post('/api/customers', attachUser, requireAction('customers.create'), (req, res) => {
  try {
    const { name, email, phone, address } = req.body;
    const demoBlock = refuseLiveCreateIfDemoLoaded(db, isDemoCustomerPayload({ name, phone }));
    if (demoBlock) {
      return res.status(409).json(demoBlock);
    }
    const id = uuidv4();

    db.prepare('INSERT INTO customers (id, name, email, phone, address) VALUES (?, ?, ?, ?, ?)').run(id, name, email, phone, address);

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'create',
      entity: 'customer',
      entityId: id,
      summary: `Created customer ${name}`,
    });

    res.status(201).json({
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
      createdAt: customer.created_at,
      updatedAt: customer.updated_at,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update customer
app.put('/api/customers/:id', attachUser, requireAction('customers.edit'), (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, phone, address } = req.body;

    db.prepare("UPDATE customers SET name = ?, email = ?, phone = ?, address = ?, updated_at = datetime('now') WHERE id = ?").run(name, email, phone, address, id);

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'update',
      entity: 'customer',
      entityId: id,
      summary: `Updated customer ${customer?.name || id}`,
    });
    res.json({
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
      createdAt: customer.created_at,
      updatedAt: customer.updated_at
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete customer
app.delete('/api/customers/:id', attachUser, requireAction('customers.delete'), (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(req.params.id);
    db.prepare('DELETE FROM customers WHERE id = ?').run(req.params.id);
    writeAudit(db, req, {
      action: 'delete',
      entity: 'customer',
      entityId: req.params.id,
      summary: existing ? `Deleted customer ${existing.name}` : `Deleted customer ${req.params.id}`,
    });
    res.json({ message: 'Customer deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== INVOICE ROUTES =====================

function mapInvoice(row, perms) {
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
    createdAt: row.created_at,
    notes: row.notes
  }, perms);
}

/** Resolve payment portions for an invoice row (legacy-safe). */
function invoicePaymentSplit(row) {
  const total = Number(row.total) || 0;
  let cash = Number(row.cash_amount) || 0;
  let card = Number(row.card_amount) || 0;
  let credit = Number(row.credit_amount) || 0;
  let bank = Number(row.bank_amount) || 0;
  let cheque = Number(row.cheque_amount) || 0;
  let jazzcash = Number(row.jazzcash_amount) || 0;
  let easypaisa = Number(row.easypaisa_amount) || 0;
  const sum = cash + card + credit + bank + cheque + jazzcash + easypaisa;
  if (sum <= 0 && total > 0) {
    const method = row.payment_method || 'cash';
    if (method === 'card') card = total;
    else if (method === 'credit') credit = total;
    else if (method === 'bank') bank = total;
    else if (method === 'cheque') cheque = total;
    else if (method === 'jazzcash') jazzcash = total;
    else if (method === 'easypaisa') easypaisa = total;
    else cash = total;
  }
  if ((row.payment_method || 'cash') === 'cash' && cash > total && total > 0) {
    cash = total;
  }
  return { cash, card, credit, bank, cheque, jazzcash, easypaisa, total };
}

// Get invoices — optional q / from / to / limit / offset
app.get('/api/invoices', attachUser, (req, res) => {
  try {
    if (!canReadInvoices(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const q = String(req.query.q || '').trim();
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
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
    if (from) {
      where.push(`date(created_at) >= date(?)`);
      params.push(from);
    }
    if (to) {
      where.push(`date(created_at) <= date(?)`);
      params.push(to);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const orderSql = 'ORDER BY created_at DESC';

    if (!paged) {
      const invoices = db.prepare(`SELECT * FROM invoices ${whereSql} ${orderSql}`).all(...params);
      return res.json(invoices.map((i) => mapInvoice(i, req.perms)));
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
    const items = invoices.map((i) => mapInvoice(i, req.perms));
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
        profit: Number(aggregates.profit) || 0,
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

    const where = [];
    const params = [];
    if (q) {
      where.push(
        `(invoice_number LIKE ? COLLATE NOCASE OR customer_name LIKE ? COLLATE NOCASE OR IFNULL(notes,'') LIKE ? COLLATE NOCASE)`
      );
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    if (from) {
      where.push(`date(created_at) >= date(?)`);
      params.push(from);
    }
    if (to) {
      where.push(`date(created_at) <= date(?)`);
      params.push(to);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const rows = db
      .prepare(`SELECT * FROM invoices ${whereSql} ORDER BY created_at DESC`)
      .all(...params)
      .map((i) => mapInvoice(i, req.perms));

    const includeProfit = canPerformAction(req.perms, 'view.profit');
    const headers = [
      'invoiceNumber',
      'date',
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
      profit,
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

    if (discount > 0 && !req.perms.actions.includes('discount.apply') && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Discount not allowed for this account' });
    }

    const countResult = db.prepare('SELECT COUNT(*) as count FROM invoices').get();
    const invoiceNumber = `INV-${String(countResult.count + 1).padStart(6, '0')}`;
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
      else if (method === 'mixed') cash = billTotal;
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

    if (batchMode) {
      for (const item of items) {
        const pid = item?.productId;
        if (!pid) continue;
        const product = db.prepare('SELECT name FROM products WHERE id = ?').get(pid);
        const check = validateSaleItemExpiry(db, item, product?.name || item.productName, {
          batchMode: true,
          allowExpired: false,
        });
        if (!check.ok) {
          if (managerOverridePin && !overrideAuthorized) {
            overrideAuthorized = verifyManagerPin(db, readTemplateConfig, managerOverridePin);
            if (!overrideAuthorized) {
              return res.status(403).json({ error: 'Invalid manager PIN' });
            }
          }
          if (!overrideAuthorized) {
            return res.status(400).json({ error: check.error });
          }
          overrideLines.push(item);
        }
      }
    }

    const id = uuidv4();
    const storedItems = [];

    const tx = db.transaction(() => {
      for (const item of items) {
        const qty = Number(item.quantity) || 0;
        if (qty <= 0 || !item.productId) {
          storedItems.push(item);
          continue;
        }

        if (batchMode) {
          const productRow = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
          const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
          const saleUnit = pickSaleUnit(item, productRow);
          const storedLine = {
            ...item,
            saleUnit,
            unitsPerPack: pack > 0 ? pack : undefined,
          };

          if (pack > 1) {
            const tablets = saleQtyToTablets(qty, saleUnit, pack);
            const allocations = item.batchId
              ? deductTabletsFromBatch(db, item.batchId, tablets, pack)
              : deductTabletsFefo(db, item.productId, tablets, pack);
            const lineCost = allocations.reduce((sum, a) => sum + a.qty * a.costPrice, 0);
            const avgCost = tablets > 0 ? lineCost / tablets : Number(item.costPrice) || 0;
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
            saleUnit,
            unitsPerPack: pack > 0 ? pack : undefined,
          };
          if (pack > 1) {
            const tablets = saleQtyToTablets(qty, saleUnit, pack);
            deductTabletsFromProduct(db, productRow, tablets, pack);
          } else {
            db.prepare(
              "UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?"
            ).run(qty, item.productId);
          }
          storedItems.push(storedLine);
        }
      }

      db.prepare(
        `INSERT INTO invoices (
          id, invoice_number, customer_id, customer_name, items,
          subtotal, discount, tax, total, profit, payment_method,
          cash_amount, card_amount, credit_amount,
          bank_amount, cheque_amount, jazzcash_amount, easypaisa_amount,
          notes, salesman
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        invoiceNumber,
        customerId || null,
        customerName,
        JSON.stringify(storedItems),
        subtotal,
        discount,
        Math.max(0, Number(tax) || 0),
        total,
        profit,
        method,
        cash,
        card,
        credit,
        bank,
        cheque,
        jazzcash,
        easypaisa,
        notes || null,
        typeof salesman === 'string' ? salesman.trim() : ''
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
    res.status(500).json({ error: error.message });
  }
});

// Delete invoice
app.delete('/api/invoices/:id', attachUser, requireAction('invoices.delete'), (req, res) => {
  try {
    const { id } = req.params;

    const invoice = db.prepare('SELECT items, invoice_number FROM invoices WHERE id = ?').get(id);
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    const items = JSON.parse(invoice.items || '[]');
    const batchMode = isBatchInventoryEnabled(db);
    const productIds = [];
    const tx = db.transaction(() => {
      for (const item of items) {
        if (!item.productId || !item.quantity) continue;
        if (batchMode && Array.isArray(item.batchAllocations) && item.batchAllocations.length > 0) {
          restoreBatchAllocations(db, item.batchAllocations);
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
      .map(mapProduct);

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

function formatReturn(row) {
  if (!row) return null;
  return {
    id: row.id,
    returnNumber: row.return_number,
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    items: JSON.parse(row.items || '[]'),
    subtotal: row.subtotal,
    total: row.total,
    profitReversed: row.profit_reversed,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

function getReturnedQtyByInvoice(invoiceId) {
  const rows = db.prepare('SELECT items FROM returns WHERE invoice_id = ?').all(invoiceId);
  const map = {};
  for (const row of rows) {
    const items = JSON.parse(row.items || '[]');
    for (const item of items) {
      map[item.productId] = (map[item.productId] || 0) + item.quantity;
    }
  }
  return map;
}

// Returned quantities per product for an invoice
app.get('/api/returns/invoice/:invoiceId', attachUser, (req, res) => {
  try {
    if (
      !canAccessPage(req.perms, 'returns') &&
      !canPerformAction(req.perms, 'returns.create')
    ) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const returned = getReturnedQtyByInvoice(req.params.invoiceId);
    res.json({ returned });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get all returns
app.get('/api/returns', attachUser, requirePage('returns', 'pos', 'analytics'), (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM returns ORDER BY created_at DESC').all();
    res.json(rows.map(formatReturn));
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

    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    const soldItems = JSON.parse(invoice.items || '[]');
    const returnedMap = getReturnedQtyByInvoice(invoiceId);
    const returnItems = [];
    const batchMode = isBatchInventoryEnabled(db);

    for (const item of items) {
      const sold = soldItems.find((s) => s.productId === item.productId);
      if (!sold) {
        return res.status(400).json({ error: `Product "${item.productName || item.productId}" was not on this invoice` });
      }

      const alreadyReturned = returnedMap[item.productId] || 0;
      const maxReturn = sold.quantity - alreadyReturned;

      if (item.quantity <= 0) {
        return res.status(400).json({ error: 'Return quantity must be greater than 0' });
      }
      if (item.quantity > maxReturn) {
        return res.status(400).json({
          error: `Cannot return ${item.quantity} of "${sold.productName}". Max returnable: ${maxReturn}`,
        });
      }

      const lineTotal = sold.sellingPrice * item.quantity;
      returnItems.push({
        productId: sold.productId,
        productName: sold.productName,
        quantity: item.quantity,
        costPrice: sold.costPrice,
        sellingPrice: sold.sellingPrice,
        total: lineTotal,
        saleUnit: sold.saleUnit,
        unitsPerPack: sold.unitsPerPack,
        batchAllocations: sold.batchAllocations,
      });
    }

    const subtotal = returnItems.reduce((sum, i) => sum + i.total, 0);
    const total = subtotal;
    const profitReversed = returnItems.reduce(
      (sum, i) => sum + (i.sellingPrice - i.costPrice) * i.quantity,
      0
    );

    const countResult = db.prepare('SELECT COUNT(*) as count FROM returns').get();
    const returnNumber = `RET-${String(countResult.count + 1).padStart(6, '0')}`;
    const id = uuidv4();

    db.prepare(
      `INSERT INTO returns (id, return_number, invoice_id, invoice_number, customer_id, customer_name, items, subtotal, total, profit_reversed, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      returnNumber,
      invoiceId,
      invoice.invoice_number,
      invoice.customer_id,
      invoice.customer_name,
      JSON.stringify(returnItems),
      subtotal,
      total,
      profitReversed,
      notes || null
    );

    for (const item of returnItems) {
      const sold = soldItems.find((s) => s.productId === item.productId);
      if (batchMode && sold) {
        restoreSaleReturn(db, sold, item.quantity);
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
      }
    }

    const row = db.prepare('SELECT * FROM returns WHERE id = ?').get(id);
    writeAudit(db, req, {
      action: 'create',
      entity: 'return',
      entityId: id,
      summary: `Return ${returnNumber} for ${invoice.invoice_number}`,
    });
    res.status(201).json(formatReturn(row));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete return (admin reversal — removes stock again)
app.delete('/api/returns/:id', attachUser, requireAction('returns.delete'), (req, res) => {
  try {
    const { id } = req.params;
    const row = db.prepare('SELECT items, return_number FROM returns WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ error: 'Return not found' });
    }

    const items = JSON.parse(row.items || '[]');
    const batchMode = isBatchInventoryEnabled(db);
    for (const item of items) {
      const productRow = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
      const pack = resolveUnitsPerPack(productRow) || Number(item.unitsPerPack) || 0;
      const saleUnit = pickSaleUnit(item, productRow);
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
          db.prepare("UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?").run(
            item.quantity,
            item.productId
          );
        }
      } else {
        db.prepare("UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?").run(
          item.quantity,
          item.productId
        );
      }
    }

    db.prepare('DELETE FROM returns WHERE id = ?').run(id);
    writeAudit(db, req, {
      action: 'delete',
      entity: 'return',
      entityId: id,
      summary: `Deleted return ${row.return_number}`,
    });
    res.json({ message: 'Return deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== SETTINGS ROUTES =====================

// Get invoice settings
app.get('/api/settings/invoice', attachUser, (req, res) => {
  try {
    const settings = db.prepare('SELECT * FROM invoice_settings LIMIT 1').get();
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
    if (!isManagerPinConfigured(db, readTemplateConfig)) {
      return res.status(400).json({ error: 'Manager PIN is not configured in Settings' });
    }
    if (!verifyManagerPin(db, readTemplateConfig, req.body?.pin)) {
      return res.status(403).json({ error: 'Invalid manager PIN' });
    }
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update invoice settings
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

    if (templateJson !== undefined) {
      db.prepare(
        "UPDATE invoice_settings SET company_name = ?, address = ?, phone = ?, email = ?, footer_text = ?, template_config = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(companyName, address, phone, email, footerText, templateJson, id);
    } else {
      db.prepare(
        "UPDATE invoice_settings SET company_name = ?, address = ?, phone = ?, email = ?, footer_text = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(companyName, address, phone, email, footerText, id);
    }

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
  const d =
    dateInput instanceof Date
      ? dateInput
      : (() => {
          const s = String(dateInput || '').trim();
          if (!s) return new Date(NaN);
          if (/[zZ]$/.test(s) || /[+-]\d{2}:\d{2}$/.test(s)) return new Date(s);
          if (s.includes('T')) return new Date(`${s}Z`);
          return new Date(`${s.replace(' ', 'T')}Z`);
        })();
  return d.toLocaleDateString('en-CA', { timeZone });
}

function invoiceCreditPortion(row) {
  const split = invoicePaymentSplit(row);
  return split.credit;
}

function customerCreditBalance(customerId) {
  const invoices = db
    .prepare(`SELECT * FROM invoices WHERE customer_id = ?`)
    .all(customerId);
  const creditSales = invoices.reduce((s, inv) => s + invoiceCreditPortion(inv), 0);

  // Returns against invoices that had credit: reduce receivable proportionally by credit share
  const creditReturnRows = db
    .prepare(
      `SELECT r.total as return_total, i.total as invoice_total, i.credit_amount, i.payment_method,
              i.cash_amount, i.card_amount
       FROM returns r
       INNER JOIN invoices i ON i.id = r.invoice_id
       WHERE i.customer_id = ?`
    )
    .all(customerId);
  const creditReturns = creditReturnRows.reduce((s, r) => {
    const credit = invoiceCreditPortion(r);
    const invTotal = Number(r.invoice_total) || 0;
    if (credit <= 0 || invTotal <= 0) return s;
    const share = Math.min(1, credit / invTotal);
    return s + (Number(r.return_total) || 0) * share;
  }, 0);

  const payments =
    db
      .prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM credit_payments WHERE customer_id = ?`)
      .get(customerId)?.total || 0;

  return Math.max(0, creditSales - creditReturns - payments);
}

app.get('/api/credit/balances', attachUser, requirePage('credit'), (req, res) => {
  try {
    const customers = db.prepare('SELECT * FROM customers ORDER BY name ASC').all();
    const rows = customers
      .map((c) => {
        const invoices = db.prepare(`SELECT * FROM invoices WHERE customer_id = ?`).all(c.id);
        const creditSales = invoices.reduce((s, inv) => s + invoiceCreditPortion(inv), 0);
        const creditReturnRows = db
          .prepare(
            `SELECT r.total as return_total, i.total as invoice_total, i.credit_amount, i.payment_method,
                    i.cash_amount, i.card_amount
             FROM returns r
             INNER JOIN invoices i ON i.id = r.invoice_id
             WHERE i.customer_id = ?`
          )
          .all(c.id);
        const creditReturns = creditReturnRows.reduce((s, r) => {
          const credit = invoiceCreditPortion(r);
          const invTotal = Number(r.invoice_total) || 0;
          if (credit <= 0 || invTotal <= 0) return s;
          return s + (Number(r.return_total) || 0) * Math.min(1, credit / invTotal);
        }, 0);
        const payments =
          db
            .prepare(`SELECT COALESCE(SUM(amount), 0) as total FROM credit_payments WHERE customer_id = ?`)
            .get(c.id)?.total || 0;
        const balance = Math.max(0, creditSales - creditReturns - payments);
        return {
          customerId: c.id,
          customerName: c.name,
          phone: c.phone,
          creditSales,
          creditReturns,
          payments,
          balance,
        };
      })
      .filter((r) => r.creditSales > 0 || r.payments > 0 || r.balance > 0)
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
                i.cash_amount, i.card_amount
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
      const creditRefund = (Number(ret.total) || 0) * Math.min(1, credit / invTotal);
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
      return { ...e, balance: Math.max(0, running) };
    });

    res.json({
      customerId: customer.id,
      customerName: customer.name,
      phone: customer.phone,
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

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    const payAmount = Number(amount);
    if (!payAmount || payAmount <= 0) {
      return res.status(400).json({ error: 'Amount must be greater than zero' });
    }

    const balance = customerCreditBalance(customerId);
    if (payAmount > balance + 0.001) {
      return res.status(400).json({
        error: `Payment exceeds balance (${balance.toFixed(2)})`,
      });
    }

    const countResult = db.prepare('SELECT COUNT(*) as count FROM credit_payments').get();
    const paymentNumber = `CRP-${String(countResult.count + 1).padStart(6, '0')}`;
    const id = uuidv4();
    const payMethod = ['cash', 'card', 'bank'].includes(method) ? method : 'cash';

    db.prepare(
      `INSERT INTO credit_payments (id, payment_number, customer_id, customer_name, amount, method, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, paymentNumber, customerId, customer.name, payAmount, payMethod, notes?.trim() || null);

    writeAudit(db, req, {
      action: 'create',
      entity: 'credit_payment',
      entityId: id,
      summary: `Credit payment ${paymentNumber} for ${customer.name}`,
    });
    res.status(201).json(mapCreditPayment(db.prepare('SELECT * FROM credit_payments WHERE id = ?').get(id)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/credit/payments/:id', attachUser, requireAction('credit.deletePayment'), (req, res) => {
  try {
    const existing = db.prepare('SELECT * FROM credit_payments WHERE id = ?').get(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Payment not found' });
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
  const invoices = db.prepare('SELECT * FROM invoices').all();
  const returns = db.prepare('SELECT * FROM returns').all();
  const purchases = db.prepare('SELECT * FROM purchases').all();
  const creditPayments = db.prepare('SELECT * FROM credit_payments').all();
  let expenses = [];
  try {
    expenses = db.prepare('SELECT * FROM expenses').all();
  } catch {
    expenses = [];
  }

  const dayInvoices = invoices.filter((i) => toDateKeyInTz(i.created_at, timeZone) === businessDate);
  const dayReturns = returns.filter((r) => toDateKeyInTz(r.created_at, timeZone) === businessDate);
  const dayPurchases = purchases.filter((p) => toDateKeyInTz(p.created_at, timeZone) === businessDate);
  const dayCreditPay = creditPayments.filter(
    (p) => toDateKeyInTz(p.created_at, timeZone) === businessDate
  );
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
  }

  const returnsTotal = dayReturns.reduce((s, r) => s + (r.total || 0), 0);
  const purchasesTotal = dayPurchases.reduce((s, p) => s + (p.total || 0), 0);
  const creditCollected = dayCreditPay.reduce((s, p) => s + (p.amount || 0), 0);
  const expensesTotal = dayExpenses.reduce((s, e) => s + (e.amount || 0), 0);
  const cashExpenses = dayExpenses
    .filter((e) => (e.method || 'cash') === 'cash')
    .reduce((s, e) => s + (e.amount || 0), 0);
  const cashInDrawer = (byPayment.cash || 0) + creditCollected - returnsTotal - cashExpenses;

  return {
    businessDate,
    timeZone,
    invoiceCount: dayInvoices.length,
    salesTotal,
    profitTotal,
    byPayment,
    mixedCount,
    returnsCount: dayReturns.length,
    returnsTotal,
    purchasesCount: dayPurchases.length,
    purchasesTotal,
    creditPaymentsCount: dayCreditPay.length,
    creditCollected,
    expensesCount: dayExpenses.length,
    expensesTotal,
    /** Allocated cash sales + credit collections − returns − cash expenses */
    estimatedCash: cashInDrawer,
  };
}

app.get('/api/day-close/summary', attachUser, requirePage('dayClose'), (req, res) => {
  try {
    const timeZone = typeof req.query.tz === 'string' && req.query.tz ? req.query.tz : 'Asia/Karachi';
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
    // POS soft-check: any authenticated user with POS/dayClose can see if day is closed
    if (!canAccessPage(req.perms, 'dayClose') && !canAccessPage(req.perms, 'pos')) {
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
    const timeZone = typeof req.body.timeZone === 'string' ? req.body.timeZone : 'Asia/Karachi';
    const businessDate =
      typeof req.body.businessDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.businessDate)
        ? req.body.businessDate
        : toDateKeyInTz(new Date(), timeZone);

    const existing = db.prepare('SELECT * FROM day_closes WHERE business_date = ?').get(businessDate);
    if (existing) {
      return res.status(400).json({ error: `Day ${businessDate} is already closed` });
    }

    const summary = buildDaySummary(businessDate, timeZone);
    const openingCash = Number(req.body.openingCash) || 0;
    const closingCash =
      req.body.closingCash !== undefined && req.body.closingCash !== null && req.body.closingCash !== ''
        ? Number(req.body.closingCash)
        : openingCash + (summary.estimatedCash || 0);
    const notes = req.body.notes?.trim() || null;
    const closedBy = req.user?.full_name || req.user?.email || req.user?.id || 'user';

    const id = uuidv4();
    db.prepare(
      `INSERT INTO day_closes (id, business_date, summary, opening_cash, closing_cash, notes, closed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(id, businessDate, JSON.stringify(summary), openingCash, closingCash, notes, closedBy);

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
  try {
    items = JSON.parse(row.items || '[]');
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
    priceMode: row.price_mode === 'wholesale' ? 'wholesale' : 'retail',
    subtotal: Number(row.subtotal) || 0,
    salesman: row.salesman || undefined,
    heldAt: row.held_at,
  };
}

// Held / parked POS bills (SQLite — survives restart)
app.get('/api/held-bills', attachUser, requirePage('pos'), (req, res) => {
  try {
    const rows = db
      .prepare('SELECT * FROM held_bills ORDER BY held_at DESC LIMIT 50')
      .all();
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
      JSON.stringify(items),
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
    const result = db.prepare('DELETE FROM held_bills WHERE id = ?').run(id);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Held bill not found' });
    }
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
// eslint-disable-next-line no-unused-vars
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
