/**
 * Auth, user management, and manager PIN verification routes.
 */
import crypto from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import { extractSessionToken } from '../middleware/auth.js';
import { resolvePermissions, sanitizePermissionsPayload } from '../permissions.js';
import { collectChanges, withChangesMeta, changesSummarySuffix } from '../auditDiff.js';
import { userAuditMeta } from '../auditMeta.js';
import { createAuthRepository } from '../repositories/authRepository.js';
import { createSettingsRepository } from '../repositories/settingsRepository.js';
import {
  getShopTypeDefaults,
  getShopTypePrintSeed,
  getShopTypeSeedIdentity,
  DEFAULT_SHOP_TYPE,
  resolveSetupShopType,
  getEditionProductName,
} from '../shopType.js';
import { attemptManagerPin, hashDigitsPin, verifyDigitsPin } from '../managerPin.js';
import {
  authAttemptStatus,
  authLockMessage,
  clearAuthFailures,
  recordAuthFailure,
} from '../authRateLimit.js';

export function registerAuthRoutes(app, {
  attachUser,
  requireAdmin,
  requireSelfOrAdmin,
  authRepository,
  prisma,
  writeAudit,
  shopTypeMode,
  refreshTemplateConfigCache,
  getTemplateConfig,
  MAX_USERS = 5,
  MAX_CASHIERS = 4,
}) {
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
    billPinConfigured: Boolean(row.bill_pin_hash && row.bill_pin_salt),
    userCode: row.user_code ? String(row.user_code) : null,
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
  if (typeof password !== 'string' || !password || !storedHash || !salt) return false;
  try {
    const candidate = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
    const stored = Buffer.from(storedHash, 'hex');
    if (candidate.length !== stored.length) return false;
    return crypto.timingSafeEqual(stored, candidate);
  } catch {
    return false;
  }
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

function verifyStoredPassword(password, user) {
  if (!user || typeof password !== 'string' || !password) return false;
  if (user.password_salt) {
    return verifyPassword(password, user.password_hash, user.password_salt);
  }
  return legacyVerify(password) === user.password_hash;
}

async function authenticateWithPassword(email, password) {
  const user = await authRepository.findUserByEmailInsensitive(email);
  if (!user || !verifyStoredPassword(password, user)) {
    return { ok: false, error: 'Invalid email or password' };
  }

  // Legacy account: upgrade hash after successful verify
  if (!user.password_salt) {
    const { hash, salt } = hashPassword(password);
    await authRepository.updateUser(user.id, {
      password_hash: hash,
      password_salt: salt,
    });
    user.password_hash = hash;
    user.password_salt = salt;
  }

  return { ok: true, user };
}

async function findUserByBillId(userId) {
  const raw = String(userId || '').trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) {
    const byCode = await authRepository.findUserByUserCode(raw);
    if (byCode) return byCode;
    const normalized = String(Number.parseInt(raw, 10));
    if (normalized !== raw) {
      const byNorm = await authRepository.findUserByUserCode(normalized);
      if (byNorm) return byNorm;
    }
  }
  return authRepository.findUserByEmailInsensitive(raw);
}

async function authenticateWithBillPin(userId, pin) {
  const user = await findUserByBillId(userId);
  if (!user) {
    return { ok: false, error: 'Invalid User ID or PIN' };
  }
  if (!user.user_code) {
    return {
      ok: false,
      error: 'User ID not assigned — admin must set it on Users page',
      status: 400,
    };
  }
  if (!user.bill_pin_hash || !user.bill_pin_salt) {
    return {
      ok: false,
      error: 'Bill PIN not set — set it under Profile or Users',
      status: 400,
    };
  }
  if (!verifyDigitsPin(user.bill_pin_hash, user.bill_pin_salt, pin)) {
    return { ok: false, error: 'Invalid User ID or PIN' };
  }
  return { ok: true, user };
}

function parseBillPinOrError(raw, { required = false } = {}) {
  const value = String(raw ?? '').trim();
  if (!value) {
    if (required) return { error: 'Bill PIN is required (4–6 digits)' };
    return { pin: null };
  }
  try {
    return { pin: value, secrets: hashDigitsPin(value, 'Bill PIN') };
  } catch (err) {
    return { error: err.message || 'Invalid Bill PIN' };
  }
}

/** Short numeric User ID: 1–9999 (no leading zeros). */
function parseUserCodeOrError(raw, { required = false } = {}) {
  const value = String(raw ?? '').trim();
  if (!value) {
    if (required) return { error: 'User ID is required (e.g. 1, 2, 3)' };
    return { code: null };
  }
  if (!/^[1-9]\d{0,3}$/.test(value)) {
    return { error: 'User ID must be a number from 1 to 9999' };
  }
  return { code: value };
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
    const loginKey = String(email || '').trim() || 'unknown';
    const lock = authAttemptStatus('login', loginKey);
    if (lock.locked) {
      return res.status(429).json({ error: authLockMessage(lock.remainingMs) });
    }
    const auth = await authenticateWithPassword(email, password);
    if (!auth.ok) {
      const fail = recordAuthFailure('login', loginKey);
      if (fail.locked) {
        return res.status(429).json({ error: authLockMessage(fail.remainingMs) });
      }
      return res.status(401).json({ error: auth.error });
    }
    const user = auth.user;
    clearAuthFailures('login', loginKey);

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

/**
 * Resolve User ID → display name for bill confirm dialog (no secrets).
 */
app.post('/api/auth/cashier-lookup', attachUser, async (req, res) => {
  try {
    const userId = String(req.body?.userId || req.body?.email || '').trim();
    if (!userId) {
      return res.status(400).json({ error: 'User ID is required' });
    }
    const user = await findUserByBillId(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (!user.user_code) {
      return res.status(400).json({
        error: 'User ID not assigned — admin must set it on Users page',
      });
    }
    res.json({
      userId: String(user.user_code),
      email: user.email,
      fullName: user.full_name || user.email,
      billPinConfigured: Boolean(user.bill_pin_hash && user.bill_pin_salt),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * Shared-counter confirm: short User ID + bill PIN on each save.
 * Issues a fresh session for that cashier so created_by / permissions match.
 */
app.post('/api/auth/confirm-cashier', attachUser, async (req, res) => {
  try {
    const userId = String(req.body?.userId || req.body?.email || '').trim();
    const pin = req.body?.pin ?? req.body?.password;
    const pinKey = userId || 'unknown';
    const lock = authAttemptStatus('billPin', pinKey);
    if (lock.locked) {
      return res.status(429).json({ error: authLockMessage(lock.remainingMs) });
    }
    const auth = await authenticateWithBillPin(userId, pin);
    if (!auth.ok) {
      const fail = recordAuthFailure('billPin', pinKey);
      await writeAudit(req, {
        action: 'auth.confirm_cashier_fail',
        entity: 'auth',
        entityId: req.user?.id || 'anon',
        summary: 'Failed bill cashier confirmation',
        meta: { userId: userId || null, locked: fail.locked },
      });
      if (fail.locked) {
        return res.status(429).json({ error: authLockMessage(fail.remainingMs) });
      }
      return res.status(auth.status || 401).json({ error: auth.error });
    }
    const user = auth.user;
    // Prevent privilege escalation: cashiers cannot mint an admin session via bill PIN.
    if (user.role === 'admin' && String(req.user?.id || '') !== String(user.id)) {
      return res.status(403).json({
        error: 'Cannot switch to an admin account with bill PIN',
      });
    }
    clearAuthFailures('billPin', pinKey);
    const session = await createSession(user.id);
    await writeAudit(req, {
      action: 'auth.confirm_cashier',
      entity: 'session',
      entityId: user.id,
      summary: `Bill confirm ${user.user_code || user.email}`,
      meta: {
        ...userAuditMeta(user),
        userCode: user.user_code || null,
        previousUserId: req.user?.id || null,
      },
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
    const { email, password, fullName, role: rawRole = 'cashier', billPin, userCode } = req.body;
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

    const pinParsed = parseBillPinOrError(billPin, { required: true });
    if (pinParsed.error) {
      return res.status(400).json({ error: pinParsed.error });
    }
    const codeParsed = parseUserCodeOrError(userCode, { required: true });
    if (codeParsed.error) {
      return res.status(400).json({ error: codeParsed.error });
    }
    const codeTaken = await authRepository.findUserByUserCode(codeParsed.code);
    if (codeTaken) {
      return res.status(400).json({ error: `User ID ${codeParsed.code} is already assigned` });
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
      bill_pin_hash: pinParsed.secrets.hash,
      bill_pin_salt: pinParsed.secrets.salt,
      user_code: codeParsed.code,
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
    const shopPhone = String(phone || '').trim().slice(0, 30);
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
        user_code: '1',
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
      summary: isSelfChange
        ? `Password changed for ${user.email}`
        : `Password reset for ${user.email}`,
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
    const { fullName, avatarUrl, role: rawRole, billPin, currentPassword, userCode } = req.body;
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

    if (userCode !== undefined) {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Only admin can assign User ID' });
      }
      const codeParsed = parseUserCodeOrError(userCode, { required: true });
      if (codeParsed.error) {
        return res.status(400).json({ error: codeParsed.error });
      }
      const codeTaken = await authRepository.findUserByUserCode(codeParsed.code);
      if (codeTaken && codeTaken.id !== id) {
        return res.status(400).json({ error: `User ID ${codeParsed.code} is already assigned` });
      }
      updateData.user_code = codeParsed.code;
    }

    if (billPin !== undefined && String(billPin).trim() !== '') {
      const pinParsed = parseBillPinOrError(billPin, { required: true });
      if (pinParsed.error) {
        return res.status(400).json({ error: pinParsed.error });
      }
      // Own Profile: confirm with login password (PIN is easy to forget).
      // Admin on Users can still set another account's PIN without their password.
      const isSelf = String(id) === String(req.user.id);
      if (isSelf || req.user.role !== 'admin') {
        if (typeof currentPassword !== 'string' || !currentPassword.trim()) {
          return res.status(400).json({ error: 'Current password is required' });
        }
        if (!verifyStoredPassword(currentPassword, existingUser)) {
          return res.status(403).json({ error: 'Current password is incorrect' });
        }
      }
      updateData.bill_pin_hash = pinParsed.secrets.hash;
      updateData.bill_pin_salt = pinParsed.secrets.salt;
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
        userCode: existingUser.user_code || null,
        billPinConfigured: Boolean(existingUser.bill_pin_hash && existingUser.bill_pin_salt),
      },
      {
        fullName: user.full_name,
        avatarUrl: user.avatar_url,
        role: user.role,
        userCode: user.user_code || null,
        billPinConfigured: Boolean(user.bill_pin_hash && user.bill_pin_salt),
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
}
