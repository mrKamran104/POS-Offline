import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query } from '../db/pool.js';
import { requireAdmin, signAdminToken } from '../middleware/auth.js';
import {
  PLAN_PRESETS,
  clampValidationPeriodDays,
  DEFAULT_VALIDATION_PERIOD_DAYS,
} from '../services/licenseKey.js';
import {
  createLicenseRecord,
  formatLicense,
  formatDevice,
  logLicenseEvent,
  countActiveDevices,
} from '../services/licenseService.js';
import {
  getLoginLockout,
  recordLoginFailure,
  clearLoginFailures,
} from '../middleware/loginLockout.js';

const router = Router();

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const lock = getLoginLockout(req, email);
    if (lock.locked) {
      res.setHeader('Retry-After', String(lock.retryAfterSec || 60));
      return res.status(429).json({
        error: 'Too many failed login attempts. Try again later.',
        retryAfterSec: lock.retryAfterSec,
      });
    }

    const result = await query('SELECT * FROM admin_users WHERE email = $1', [email]);
    const admin = result.rows[0];
    if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
      const after = recordLoginFailure(req, email);
      if (after.locked) {
        res.setHeader('Retry-After', String(after.retryAfterSec || 60));
        return res.status(429).json({
          error: 'Too many failed login attempts. Try again later.',
          retryAfterSec: after.retryAfterSec,
        });
      }
      return res.status(401).json({
        error: 'Invalid email or password',
        remainingAttempts: after.remainingAttempts,
      });
    }

    clearLoginFailures(req, email);
    const token = await signAdminToken(admin);
    res.json({
      token,
      admin: { id: admin.id, email: admin.email, fullName: admin.full_name },
    });
  } catch (error) {
    console.error('[admin/login]', error.message || error);
    res.status(500).json({ error: 'Login failed' });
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
    const [total, active, blocked, expiringSoon, totalDevices] = await Promise.all([
      query('SELECT COUNT(*)::int AS c FROM licenses'),
      query("SELECT COUNT(*)::int AS c FROM licenses WHERE status = 'active'"),
      query("SELECT COUNT(*)::int AS c FROM licenses WHERE status = 'blocked'"),
      query(
        `SELECT COUNT(*)::int AS c FROM licenses WHERE status = 'active'
         AND current_validation_until < NOW() + INTERVAL '7 days'`
      ),
      query("SELECT COUNT(*)::int AS c FROM license_devices WHERE status = 'active'"),
    ]);

    const recentEvents = await query(
      `SELECT le.*, l.license_key, l.customer_name
       FROM license_events le
       JOIN licenses l ON l.id = le.license_id
       ORDER BY le.created_at DESC LIMIT 15`
    );

    res.json({
      stats: {
        totalLicenses: total.rows[0].c,
        activeLicenses: active.rows[0].c,
        blockedLicenses: blocked.rows[0].c,
        expiringSoon: expiringSoon.rows[0].c,
        activeDevices: totalDevices.rows[0].c,
      },
      recentEvents: recentEvents.rows.map((e) => ({
        id: e.id,
        eventType: e.event_type,
        licenseKey: e.license_key,
        customerName: e.customer_name,
        deviceId: e.device_id,
        createdAt: e.created_at,
        details: e.details,
      })),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/plans', (_req, res) => {
  res.json(PLAN_PRESETS);
});

// --- Licenses CRUD ---

router.get('/licenses', async (_req, res) => {
  const result = await query(
    `SELECT l.*,
      (SELECT COUNT(*)::int FROM license_devices d WHERE d.license_id = l.id AND d.status = 'active') AS active_devices
     FROM licenses l ORDER BY l.created_at DESC LIMIT 500`
  );
  res.json(result.rows.map((r) => formatLicense(r, r.active_devices)));
});

router.post('/licenses', async (req, res) => {
  try {
    const { customerName, customerEmail, customerPhone, planName, maxDevices, validationPeriodDays, notes } =
      req.body;

    if (!customerName?.trim()) {
      return res.status(400).json({ error: 'customerName is required' });
    }

    const preset = PLAN_PRESETS[planName];
    const license = await createLicenseRecord({
      customerName: customerName.trim(),
      customerEmail,
      customerPhone,
      planName: planName || 'standard',
      maxDevices: maxDevices ?? preset?.maxDevices ?? 1,
      validationPeriodDays: clampValidationPeriodDays(
        validationPeriodDays ?? preset?.validationPeriodDays ?? DEFAULT_VALIDATION_PERIOD_DAYS
      ),
      notes,
      adminId: req.admin.id,
    });

    await audit(req.admin.id, 'license.create', 'license', license.id, {
      licenseKey: license.license_key,
      planName: license.plan_name,
      maxDevices: license.max_devices,
    });

    res.status(201).json(formatLicense(license, 0));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/licenses/:id', async (req, res) => {
  const { id } = req.params;
  const license = await query('SELECT * FROM licenses WHERE id = $1', [id]);
  if (!license.rows.length) return res.status(404).json({ error: 'License not found' });

  const [devices, events, validations, transfers] = await Promise.all([
    query('SELECT * FROM license_devices WHERE license_id = $1 ORDER BY activated_at DESC', [id]),
    query('SELECT * FROM license_events WHERE license_id = $1 ORDER BY created_at DESC LIMIT 50', [id]),
    query('SELECT * FROM validation_history WHERE license_id = $1 ORDER BY validated_at DESC LIMIT 50', [id]),
    query('SELECT * FROM device_transfers WHERE license_id = $1 ORDER BY created_at DESC LIMIT 20', [id]),
  ]);

  const row = license.rows[0];
  res.json({
    license: formatLicense(row, devices.rows.filter((d) => d.status === 'active').length),
    devices: devices.rows.map(formatDevice),
    events: events.rows,
    validationHistory: validations.rows,
    transfers: transfers.rows,
  });
});

router.patch('/licenses/:id', async (req, res) => {
  const { id } = req.params;
  const { customerName, customerEmail, customerPhone, maxDevices, validationPeriodDays, notes, planName } =
    req.body;

  const periodDays =
    validationPeriodDays == null ? null : clampValidationPeriodDays(validationPeriodDays);

  const result = await query(
    `UPDATE licenses SET
       customer_name = COALESCE($2, customer_name),
       customer_email = COALESCE($3, customer_email),
       customer_phone = COALESCE($4, customer_phone),
       max_devices = COALESCE($5, max_devices),
       validation_period_days = COALESCE($6, validation_period_days),
       notes = COALESCE($7, notes),
       plan_name = COALESCE($8, plan_name),
       updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [id, customerName, customerEmail, customerPhone, maxDevices, periodDays, notes, planName]
  );

  if (!result.rows.length) return res.status(404).json({ error: 'License not found' });

  await audit(req.admin.id, 'license.update', 'license', id, req.body);
  const activeDevices = await countActiveDevices(id);
  res.json(formatLicense(result.rows[0], activeDevices));
});

/**
 * POST /renew ΓÇö Manual renewal approval after payment verification
 */
router.post('/licenses/:id/renew', async (req, res) => {
  const { id } = req.params;
  const { days, notes } = req.body;

  const license = await query('SELECT * FROM licenses WHERE id = $1', [id]);
  if (!license.rows.length) return res.status(404).json({ error: 'License not found' });

  const row = license.rows[0];
  if (row.status === 'blocked') {
    return res.status(400).json({ error: 'Unblock license before renewing' });
  }

  const periodDays = clampValidationPeriodDays(
    days ?? row.validation_period_days ?? DEFAULT_VALIDATION_PERIOD_DAYS
  );
  const now = new Date();
  const previousUntil = new Date(row.current_validation_until);
  const baseDate = previousUntil > now ? previousUntil : now;
  const newUntil = new Date(baseDate);
  newUntil.setDate(newUntil.getDate() + periodDays);

  const updated = await query(
    `UPDATE licenses SET
       current_validation_until = $2,
       validation_period_days = $3,
       status = 'active',
       token_epoch = COALESCE(token_epoch, 1) + 1,
       updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [id, newUntil.toISOString(), periodDays]
  );

  await logLicenseEvent(id, 'renewed', {
    adminId: req.admin.id,
    details: { previousUntil: row.current_validation_until, newUntil: newUntil.toISOString(), notes },
  });

  await audit(req.admin.id, 'license.renew', 'license', id, {
    previousUntil: row.current_validation_until,
    newUntil: newUntil.toISOString(),
    days: periodDays,
  });

  const activeDevices = await countActiveDevices(id);
  res.json({
    license: formatLicense(updated.rows[0], activeDevices),
    message: 'Renewal approved. Devices will receive updated token on next online validation.',
  });
});

router.post('/licenses/:id/block', async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body;

  const result = await query(
    `UPDATE licenses SET
       status = 'blocked',
       blocked_at = NOW(),
       blocked_reason = $2,
       token_epoch = COALESCE(token_epoch, 1) + 1,
       updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [id, reason || 'Blocked by admin']
  );
  if (!result.rows.length) return res.status(404).json({ error: 'License not found' });

  await logLicenseEvent(id, 'blocked', {
    adminId: req.admin.id,
    details: { reason, tokenEpoch: result.rows[0].token_epoch },
  });
  await audit(req.admin.id, 'license.block', 'license', id, {
    reason,
    tokenEpoch: result.rows[0].token_epoch,
  });

  const activeDevices = await countActiveDevices(id);
  res.json(formatLicense(result.rows[0], activeDevices));
});

router.post('/licenses/:id/unblock', async (req, res) => {
  const { id } = req.params;

  const result = await query(
    `UPDATE licenses SET status = 'active', blocked_at = NULL, blocked_reason = NULL, updated_at = NOW()
     WHERE id = $1 RETURNING *`,
    [id]
  );
  if (!result.rows.length) return res.status(404).json({ error: 'License not found' });

  await logLicenseEvent(id, 'unblocked', { adminId: req.admin.id });
  await audit(req.admin.id, 'license.unblock', 'license', id, {});

  const activeDevices = await countActiveDevices(id);
  res.json(formatLicense(result.rows[0], activeDevices));
});

/**
 * POST /transfer-device ΓÇö Deactivate old device slot for new machine
 */
router.post('/licenses/:id/transfer-device', async (req, res) => {
  const { id } = req.params;
  const { oldDeviceId, reason } = req.body;

  if (!oldDeviceId) return res.status(400).json({ error: 'oldDeviceId is required' });

  const device = await query(
    `SELECT * FROM license_devices WHERE license_id = $1 AND device_id = $2 AND status = 'active'`,
    [id, oldDeviceId]
  );
  if (!device.rows.length) return res.status(404).json({ error: 'Active device not found' });

  const old = device.rows[0];
  await query(
    `UPDATE license_devices SET status = 'deactivated', deactivated_at = NOW() WHERE id = $1`,
    [old.id]
  );

  await query(
    `INSERT INTO device_transfers (license_id, old_device_id, old_fingerprint_hash, transferred_by, reason)
     VALUES ($1, $2, $3, $4, $5)`,
    [id, oldDeviceId, old.fingerprint_hash, req.admin.id, reason || 'Device transfer']
  );

  await logLicenseEvent(id, 'device_deactivated', {
    adminId: req.admin.id,
    deviceId: oldDeviceId,
    details: { reason, transfer: true },
  });

  await audit(req.admin.id, 'license.transfer_device', 'license', id, { oldDeviceId, reason });

  res.json({
    success: true,
    message: 'Device slot freed. Customer can activate on new computer with same license key.',
    activeDevices: await countActiveDevices(id),
  });
});

router.post('/licenses/:licenseId/devices/:deviceId/deactivate', async (req, res) => {
  const { licenseId, deviceId } = req.params;
  const { reason } = req.body;

  const device = await query(
    `SELECT * FROM license_devices WHERE license_id = $1 AND device_id = $2 AND status = 'active'`,
    [licenseId, deviceId]
  );
  if (!device.rows.length) return res.status(404).json({ error: 'Active device not found' });

  await query(
    `UPDATE license_devices SET status = 'deactivated', deactivated_at = NOW() WHERE id = $1`,
    [device.rows[0].id]
  );

  await logLicenseEvent(licenseId, 'device_deactivated', {
    adminId: req.admin.id,
    deviceId,
    details: { reason },
  });

  await audit(req.admin.id, 'device.deactivate', 'license_device', device.rows[0].id, { deviceId, reason });

  res.json({ success: true, activeDevices: await countActiveDevices(licenseId) });
});

router.get('/devices', async (req, res) => {
  const { licenseId, status } = req.query;
  let sql = `SELECT d.*, l.license_key, l.customer_name, l.plan_name, l.max_devices
             FROM license_devices d
             JOIN licenses l ON l.id = d.license_id WHERE 1=1`;
  const params = [];

  if (licenseId) {
    params.push(licenseId);
    sql += ` AND d.license_id = $${params.length}`;
  }
  if (status) {
    params.push(status);
    sql += ` AND d.status = $${params.length}`;
  }
  sql += ' ORDER BY d.last_seen_at DESC LIMIT 500';

  const result = await query(sql, params);
  res.json(
    result.rows.map((d) => ({
      ...formatDevice(d),
      licenseKey: d.license_key,
      customerName: d.customer_name,
      planName: d.plan_name,
      maxDevices: d.max_devices,
    }))
  );
});

router.get('/audit-logs', async (_req, res) => {
  const result = await query(
    `SELECT al.*, au.email AS admin_email FROM audit_logs al
     LEFT JOIN admin_users au ON au.id = al.admin_id
     ORDER BY al.created_at DESC LIMIT 200`
  );
  res.json(result.rows);
});

async function audit(adminId, action, entityType, entityId, details) {
  await query(
    `INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, details) VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [adminId, action, entityType, entityId, JSON.stringify(details)]
  );
}

export default router;
