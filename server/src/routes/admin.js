import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { query } from '../db/pool.js';
import { requireAdmin, signAdminToken } from '../middleware/auth.js';
import { signLicenseToken } from '../services/licenseToken.js';

const router = Router();

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const result = await query('SELECT * FROM admin_users WHERE email = $1', [email]);
    const admin = result.rows[0];
    if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }
    const token = await signAdminToken(admin);
    res.json({
      token,
      admin: { id: admin.id, email: admin.email, fullName: admin.full_name },
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.use(requireAdmin);

router.get('/me', async (req, res) => {
  try {
    const result = await query('SELECT id, email, full_name, created_at FROM admin_users WHERE id = $1', [
      req.admin.id,
    ]);
    if (!result.rows.length) return res.status(404).json({ error: 'Admin not found' });
    const admin = result.rows[0];
    res.json({
      id: admin.id,
      email: admin.email,
      fullName: admin.full_name,
      createdAt: admin.created_at,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.patch('/me', async (req, res) => {
  try {
    const { fullName, email, currentPassword, newPassword } = req.body;
    const result = await query('SELECT * FROM admin_users WHERE id = $1', [req.admin.id]);
    const admin = result.rows[0];
    if (!admin) return res.status(404).json({ error: 'Admin not found' });

    if (newPassword) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required to set a new password' });
      }
      const valid = await bcrypt.compare(currentPassword, admin.password_hash);
      if (!valid) return res.status(401).json({ error: 'Current password is incorrect' });
      if (newPassword.length < 8) {
        return res.status(400).json({ error: 'New password must be at least 8 characters' });
      }
    }

    if (email && email !== admin.email) {
      const taken = await query('SELECT id FROM admin_users WHERE email = $1 AND id != $2', [email, admin.id]);
      if (taken.rows.length) return res.status(400).json({ error: 'Email is already in use' });
    }

    const passwordHash = newPassword ? await bcrypt.hash(newPassword, 10) : null;
    const updated = await query(
      `UPDATE admin_users SET
         full_name = COALESCE($2, full_name),
         email = COALESCE($3, email),
         password_hash = COALESCE($4, password_hash)
       WHERE id = $1
       RETURNING id, email, full_name, created_at`,
      [admin.id, fullName ?? null, email ?? null, passwordHash]
    );

    await audit(req.admin.id, 'admin.profile_update', 'admin', admin.id, {
      email: email || admin.email,
      passwordChanged: Boolean(newPassword),
    });

    const row = updated.rows[0];
    res.json({
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      createdAt: row.created_at,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/dashboard', async (req, res) => {
  try {
    const [accounts, devices, activeLicenses, expiringSoon] = await Promise.all([
      query("SELECT COUNT(*)::int AS c FROM accounts WHERE status = 'active'"),
      query('SELECT COUNT(*)::int AS c FROM devices'),
      query('SELECT COUNT(*)::int AS c FROM licenses WHERE revoked_at IS NULL AND expires_at > NOW()'),
      query(
        `SELECT COUNT(*)::int AS c FROM licenses WHERE revoked_at IS NULL
         AND expires_at > NOW() AND expires_at < NOW() + INTERVAL '7 days'`
      ),
    ]);

    const recentDevices = await query(
      'SELECT * FROM devices ORDER BY last_seen_at DESC LIMIT 10'
    );

    res.json({
      stats: {
        accounts: accounts.rows[0].c,
        devices: devices.rows[0].c,
        activeLicenses: activeLicenses.rows[0].c,
        expiringSoon: expiringSoon.rows[0].c,
      },
      recentDevices: recentDevices.rows.map(formatDevice),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Accounts
router.get('/accounts', async (req, res) => {
  const result = await query(
    `SELECT a.*,
      (SELECT COUNT(*)::int FROM devices d WHERE d.account_id = a.id) AS device_count,
      (SELECT COUNT(*)::int FROM licenses l WHERE l.account_id = a.id AND l.revoked_at IS NULL AND l.expires_at > NOW()) AS active_licenses
     FROM accounts a ORDER BY a.created_at DESC`
  );
  res.json(result.rows.map(formatAccount));
});

router.post('/accounts', async (req, res) => {
  const { name, contactEmail, contactPhone, maxDevices, notes } = req.body;
  const result = await query(
    `INSERT INTO accounts (name, contact_email, contact_phone, max_devices, notes)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [name, contactEmail || null, contactPhone || null, maxDevices ?? 1, notes || null]
  );
  await audit(req.admin.id, 'account.create', 'account', result.rows[0].id, { name });
  res.status(201).json(formatAccount(result.rows[0]));
});

router.patch('/accounts/:id', async (req, res) => {
  const { id } = req.params;
  const { name, contactEmail, contactPhone, maxDevices, status, notes } = req.body;
  const result = await query(
    `UPDATE accounts SET name = COALESCE($2, name), contact_email = COALESCE($3, contact_email),
     contact_phone = COALESCE($4, contact_phone), max_devices = COALESCE($5, max_devices),
     status = COALESCE($6, status), notes = COALESCE($7, notes), updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [id, name, contactEmail, contactPhone, maxDevices, status, notes]
  );
  if (!result.rows.length) return res.status(404).json({ error: 'Account not found' });
  res.json(formatAccount(result.rows[0]));
});

// Devices
router.get('/devices', async (req, res) => {
  const { accountId, status } = req.query;
  let sql = `SELECT d.*, a.name AS account_name FROM devices d
             LEFT JOIN accounts a ON a.id = d.account_id WHERE 1=1`;
  const params = [];
  if (accountId) {
    params.push(accountId);
    sql += ` AND d.account_id = $${params.length}`;
  }
  if (status) {
    params.push(status);
    sql += ` AND d.status = $${params.length}`;
  }
  sql += ' ORDER BY d.last_seen_at DESC';
  const result = await query(sql, params);
  res.json(result.rows.map((r) => ({ ...formatDevice(r), accountName: r.account_name })));
});

router.patch('/devices/:id', async (req, res) => {
  const { id } = req.params;
  const { accountId, status, shopName } = req.body;
  const result = await query(
    `UPDATE devices SET account_id = COALESCE($2, account_id), status = COALESCE($3, status),
     shop_name = COALESCE($4, shop_name), last_seen_at = NOW() WHERE id = $1 RETURNING *`,
    [id, accountId, status, shopName]
  );
  if (!result.rows.length) return res.status(404).json({ error: 'Device not found' });
  res.json(formatDevice(result.rows[0]));
});

// Licenses
router.get('/licenses', async (req, res) => {
  const result = await query(
    `SELECT l.*, a.name AS account_name, d.shop_name
     FROM licenses l
     JOIN accounts a ON a.id = l.account_id
     LEFT JOIN devices d ON d.device_id = l.device_id
     ORDER BY l.created_at DESC LIMIT 200`
  );
  res.json(result.rows.map(formatLicense));
});

router.post('/licenses/issue', async (req, res) => {
  const { deviceId, accountId, days, planName, graceDays } = req.body;

  if (!deviceId || !accountId) {
    return res.status(400).json({ error: 'deviceId and accountId are required' });
  }

  const account = await query('SELECT * FROM accounts WHERE id = $1', [accountId]);
  if (!account.rows.length) return res.status(404).json({ error: 'Account not found' });

  const device = await query('SELECT * FROM devices WHERE device_id = $1', [deviceId]);
  if (!device.rows.length) return res.status(404).json({ error: 'Device not registered' });

  const maxDevices = account.rows[0].max_devices;
  const activeCount = await query(
    `SELECT COUNT(DISTINCT device_id)::int AS c FROM licenses
     WHERE account_id = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
    [accountId]
  );

  const deviceAlreadyLicensed = await query(
    `SELECT id FROM licenses WHERE device_id = $1 AND revoked_at IS NULL AND expires_at > NOW()`,
    [deviceId]
  );

  if (!deviceAlreadyLicensed.rows.length && activeCount.rows[0].c >= maxDevices) {
    return res.status(400).json({
      error: `Account limit reached (${maxDevices} device(s)). Revoke old license or increase max_devices.`,
    });
  }

  const licenseDays = days ?? parseInt(process.env.DEFAULT_LICENSE_DAYS || '30', 10);
  const grace = graceDays ?? parseInt(process.env.GRACE_PERIOD_DAYS || '7', 10);
  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + licenseDays);

  const licenseId = uuidv4();
  const { token, jti } = await signLicenseToken({
    licenseId,
    accountId,
    accountName: account.rows[0].name,
    deviceId,
    expiresAt,
    graceDays: grace,
    planName: planName || 'monthly',
  });

  await query(
    `INSERT INTO licenses (id, account_id, device_id, jti, plan_name, expires_at, grace_days, issued_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [licenseId, accountId, deviceId, jti, planName || 'monthly', expiresAt.toISOString(), grace, req.admin.id]
  );

  await query(
    `UPDATE devices SET account_id = $2, status = 'active', last_seen_at = NOW() WHERE device_id = $1`,
    [deviceId, accountId]
  );

  await audit(req.admin.id, 'license.issue', 'license', licenseId, { deviceId, accountId, expiresAt });

  res.status(201).json({
    license: {
      id: licenseId,
      deviceId,
      accountId,
      expiresAt: expiresAt.toISOString(),
      graceDays: grace,
      planName: planName || 'monthly',
    },
    token,
  });
});

router.post('/licenses/:id/renew', async (req, res) => {
  const { id } = req.params;
  const { days, planName, graceDays } = req.body;

  const existing = await query('SELECT * FROM licenses WHERE id = $1', [id]);
  if (!existing.rows.length) return res.status(404).json({ error: 'License not found' });

  const old = existing.rows[0];
  if (old.revoked_at) {
    return res.status(400).json({ error: 'Cannot renew a revoked license. Issue a new license instead.' });
  }

  const account = await query('SELECT * FROM accounts WHERE id = $1', [old.account_id]);
  if (!account.rows.length) return res.status(404).json({ error: 'Account not found' });
  if (account.rows[0].status !== 'active') {
    return res.status(400).json({ error: 'Account is suspended. Activate the account before renewing.' });
  }

  const device = await query('SELECT * FROM devices WHERE device_id = $1', [old.device_id]);
  if (!device.rows.length) return res.status(404).json({ error: 'Device not found' });
  if (device.rows[0].status === 'blocked') {
    return res.status(400).json({ error: 'Device is blocked. Unblock it before renewing.' });
  }

  const licenseDays = days ?? parseInt(process.env.DEFAULT_LICENSE_DAYS || '30', 10);
  const grace = graceDays ?? old.grace_days ?? parseInt(process.env.GRACE_PERIOD_DAYS || '7', 10);
  const now = new Date();
  const previousExpiry = new Date(old.expires_at);
  const baseDate = previousExpiry > now ? previousExpiry : now;
  const expiresAt = new Date(baseDate);
  expiresAt.setDate(expiresAt.getDate() + licenseDays);

  const licenseId = uuidv4();
  const { token, jti } = await signLicenseToken({
    licenseId,
    accountId: old.account_id,
    accountName: account.rows[0].name,
    deviceId: old.device_id,
    expiresAt,
    graceDays: grace,
    planName: planName || old.plan_name || 'monthly',
  });

  await query(
    `INSERT INTO licenses (id, account_id, device_id, jti, plan_name, expires_at, grace_days, issued_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      licenseId,
      old.account_id,
      old.device_id,
      jti,
      planName || old.plan_name || 'monthly',
      expiresAt.toISOString(),
      grace,
      req.admin.id,
    ]
  );

  await query(
    `UPDATE devices SET account_id = $2, status = 'active', last_seen_at = NOW() WHERE device_id = $1`,
    [old.device_id, old.account_id]
  );

  await audit(req.admin.id, 'license.renew', 'license', licenseId, {
    previousLicenseId: old.id,
    deviceId: old.device_id,
    accountId: old.account_id,
    expiresAt: expiresAt.toISOString(),
    wasExpired: previousExpiry <= now,
  });

  res.status(201).json({
    license: {
      id: licenseId,
      deviceId: old.device_id,
      accountId: old.account_id,
      expiresAt: expiresAt.toISOString(),
      graceDays: grace,
      planName: planName || old.plan_name || 'monthly',
      renewedFrom: old.id,
    },
    token,
  });
});

router.post('/licenses/:id/revoke', async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body;
  const result = await query(
    `UPDATE licenses SET revoked_at = NOW(), revoked_reason = $2 WHERE id = $1 AND revoked_at IS NULL RETURNING *`,
    [id, reason || 'Revoked by admin']
  );
  if (!result.rows.length) return res.status(404).json({ error: 'License not found or already revoked' });
  await audit(req.admin.id, 'license.revoke', 'license', id, { reason });
  res.json(formatLicense(result.rows[0]));
});

router.get('/audit-logs', async (req, res) => {
  const result = await query(
    `SELECT al.*, au.email AS admin_email FROM audit_logs al
     LEFT JOIN admin_users au ON au.id = al.admin_id
     ORDER BY al.created_at DESC LIMIT 100`
  );
  res.json(result.rows);
});

async function audit(adminId, action, entityType, entityId, details) {
  await query(
    `INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, details) VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [adminId, action, entityType, entityId, JSON.stringify(details)]
  );
}

function formatAccount(a) {
  return {
    id: a.id,
    name: a.name,
    contactEmail: a.contact_email,
    contactPhone: a.contact_phone,
    maxDevices: a.max_devices,
    status: a.status,
    notes: a.notes,
    deviceCount: a.device_count,
    activeLicenses: a.active_licenses,
    createdAt: a.created_at,
  };
}

function formatDevice(d) {
  return {
    id: d.id,
    deviceId: d.device_id,
    accountId: d.account_id,
    shopName: d.shop_name,
    hostname: d.hostname,
    platform: d.platform,
    appVersion: d.app_version,
    status: d.status,
    firstSeenAt: d.first_seen_at,
    lastSeenAt: d.last_seen_at,
  };
}

function formatLicense(l) {
  return {
    id: l.id,
    accountId: l.account_id,
    accountName: l.account_name,
    shopName: l.shop_name,
    deviceId: l.device_id,
    jti: l.jti,
    planName: l.plan_name,
    issuedAt: l.issued_at,
    expiresAt: l.expires_at,
    graceDays: l.grace_days,
    revokedAt: l.revoked_at,
    revokedReason: l.revoked_reason,
  };
}

export default router;
