import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { query, withTransaction } from '../db/pool.js';
import { requireAdmin, signAdminToken } from '../middleware/auth.js';
import { clampValidationPeriodDays, DEFAULT_VALIDATION_PERIOD_DAYS, CUSTOM_PLAN_SLUG, isCustomPlanSlug, parseMaxDevices } from '../services/licenseKey.js';
import {
  createLicenseRecord,
  formatLicense,
  formatDevice,
  logLicenseEvent,
  countActiveDevices,
} from '../services/licenseService.js';
import {
  listPlans,
  getPlanBySlug,
  createPlan,
  updatePlan,
  deletePlan,
} from '../services/planService.js';
import {
  getLoginLockout,
  recordLoginFailure,
  clearLoginFailures,
} from '../middleware/loginLockout.js';
import { validatePasswordStrength, normalizeEmail } from '../utils/passwordPolicy.js';
import { parsePagination, paginatedJson } from '../utils/pagination.js';

function sendError(res, error) {
  if (error?.code === '22P02') {
    return res.status(404).json({ error: 'Not found' });
  }
  if (error?.name === 'ZodError') {
    return res.status(400).json({ error: 'Invalid request' });
  }
  const status = error.status || 500;
  if (status >= 500) {
    console.error('[admin]', error?.message || error);
    return res.status(500).json({ error: 'Server error' });
  }
  res.status(status).json({ error: error.message || 'Request failed' });
}

const router = Router();

router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const normalizedEmail = normalizeEmail(email);
    const lock = getLoginLockout(req, normalizedEmail);
    if (lock.locked) {
      res.setHeader('Retry-After', String(lock.retryAfterSec || 60));
      return res.status(429).json({
        error: 'Too many failed login attempts. Try again later.',
        retryAfterSec: lock.retryAfterSec,
      });
    }

    const result = await query('SELECT * FROM admin_users WHERE email = $1', [normalizedEmail]);
    const admin = result.rows[0];
    if (!admin || !(await bcrypt.compare(password, admin.password_hash))) {
      const after = recordLoginFailure(req, normalizedEmail);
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

    clearLoginFailures(req, normalizedEmail);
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
    sendError(res, error);
  }
});

router.patch('/me', async (req, res) => {
  try {
    const { fullName, email, currentPassword, newPassword } = req.body;
    const result = await query('SELECT * FROM admin_users WHERE id = $1', [req.admin.id]);
    const admin = result.rows[0];
    if (!admin) return res.status(404).json({ error: 'Admin not found' });

    let nextEmail = null;
    if (email !== undefined) {
      nextEmail = normalizeEmail(email);
      if (!nextEmail) {
        return res.status(400).json({ error: 'Email is required' });
      }
      if (nextEmail !== admin.email) {
        if (!currentPassword) {
          return res.status(400).json({ error: 'Current password is required to change email' });
        }
        const validEmailChange = await bcrypt.compare(currentPassword, admin.password_hash);
        if (!validEmailChange) {
          return res.status(400).json({ error: 'Current password is incorrect' });
        }
        const taken = await query('SELECT id FROM admin_users WHERE email = $1 AND id != $2', [
          nextEmail,
          admin.id,
        ]);
        if (taken.rows.length) return res.status(400).json({ error: 'Email is already in use' });
      }
    }

    if (newPassword) {
      if (!currentPassword) {
        return res.status(400).json({ error: 'Current password is required to set a new password' });
      }
      const valid = await bcrypt.compare(currentPassword, admin.password_hash);
      if (!valid) return res.status(400).json({ error: 'Current password is incorrect' });
      const pwError = validatePasswordStrength(newPassword);
      if (pwError) return res.status(400).json({ error: pwError });
    }

    const emailChanging = Boolean(nextEmail && nextEmail !== admin.email);
    const passwordChanging = Boolean(newPassword);
    const passwordHash = passwordChanging ? await bcrypt.hash(newPassword, 12) : null;

    const updated = await query(
      `UPDATE admin_users SET
         full_name = COALESCE($2, full_name),
         email = COALESCE($3, email),
         password_hash = COALESCE($4, password_hash),
         token_version = CASE WHEN $5::boolean THEN COALESCE(token_version, 0) + 1 ELSE COALESCE(token_version, 0) END
       WHERE id = $1
       RETURNING id, email, full_name, created_at, COALESCE(token_version, 0)::int AS token_version`,
      [
        admin.id,
        fullName !== undefined ? String(fullName) : null,
        nextEmail,
        passwordHash,
        passwordChanging,
      ]
    );

    await audit(req.admin.id, 'admin.profile_update', 'admin', admin.id, {
      email: nextEmail || admin.email,
      passwordChanged: passwordChanging,
      emailChanged: emailChanging,
    });

    const row = updated.rows[0];
    const payload = {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      createdAt: row.created_at,
    };
    if (emailChanging || passwordChanging) {
      payload.token = await signAdminToken(row);
    }
    res.json(payload);
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/dashboard', async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 15, maxLimit: 50 });

    const [total, active, blocked, expiringSoon, totalDevices, eventsCount] = await Promise.all([
      query('SELECT COUNT(*)::int AS c FROM licenses'),
      query("SELECT COUNT(*)::int AS c FROM licenses WHERE status = 'active' AND current_validation_until >= NOW()"),
      query("SELECT COUNT(*)::int AS c FROM licenses WHERE status = 'blocked'"),
      query(
        `SELECT COUNT(*)::int AS c FROM licenses WHERE status = 'active'
         AND current_validation_until >= NOW()
         AND current_validation_until < NOW() + INTERVAL '7 days'`
      ),
      query("SELECT COUNT(*)::int AS c FROM license_devices WHERE status = 'active'"),
      query('SELECT COUNT(*)::int AS c FROM license_events'),
    ]);

    const recentEvents = await query(
      `SELECT le.*, l.license_key, l.customer_name
       FROM license_events le
       JOIN licenses l ON l.id = le.license_id
       ORDER BY le.created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );

    const eventsTotal = eventsCount.rows[0].c;
    res.json({
      stats: {
        totalLicenses: total.rows[0].c,
        activeLicenses: active.rows[0].c,
        blockedLicenses: blocked.rows[0].c,
        expiringSoon: expiringSoon.rows[0].c,
        activeDevices: totalDevices.rows[0].c,
      },
      recentEvents: paginatedJson(
        recentEvents.rows.map((e) => ({
          id: e.id,
          eventType: e.event_type,
          licenseKey: e.license_key,
          customerName: e.customer_name,
          deviceId: e.device_id,
          createdAt: e.created_at,
          details: e.details,
        })),
        eventsTotal,
        page,
        limit
      ),
    });
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/plans', async (req, res) => {
  try {
    const includeInactive = req.query.all === '1' || req.query.all === 'true';
    const plans = await listPlans({ includeInactive });
    res.json(plans);
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/plans', async (req, res) => {
  try {
    const plan = await createPlan(req.body || {});
    await audit(req.admin.id, 'plan.create', 'plan', plan.id, {
      slug: plan.slug,
      name: plan.name,
      maxDevices: plan.maxDevices,
      validationPeriodDays: plan.validationPeriodDays,
    });
    res.status(201).json(plan);
  } catch (error) {
    sendError(res, error);
  }
});

router.patch('/plans/:id', async (req, res) => {
  try {
    const plan = await updatePlan(req.params.id, req.body || {});
    await audit(req.admin.id, 'plan.update', 'plan', plan.id, {
      slug: plan.slug,
      name: plan.name,
      maxDevices: plan.maxDevices,
      validationPeriodDays: plan.validationPeriodDays,
      isActive: plan.isActive,
    });
    res.json(plan);
  } catch (error) {
    sendError(res, error);
  }
});

router.delete('/plans/:id', async (req, res) => {
  try {
    const result = await deletePlan(req.params.id);
    await audit(req.admin.id, result.deactivated ? 'plan.deactivate' : 'plan.delete', 'plan', req.params.id, {
      slug: result.plan.slug,
      deactivated: result.deactivated,
      licenseCount: result.licenseCount,
    });
    res.json({
      ...result.plan,
      deactivated: result.deactivated,
      licenseCount: result.licenseCount,
      message: result.deactivated
        ? `Plan is used by ${result.licenseCount} license(s) — deactivated instead of deleted`
        : 'Plan deleted',
    });
  } catch (error) {
    sendError(res, error);
  }
});

// --- Licenses CRUD ---

router.get('/licenses', async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 100 });

    const countResult = await query('SELECT COUNT(*)::int AS c FROM licenses');
    const total = countResult.rows[0].c;

    const result = await query(
      `SELECT l.*,
        p.name AS plan_display_name,
        (SELECT COUNT(*)::int FROM license_devices d WHERE d.license_id = l.id AND d.status = 'active') AS active_devices
       FROM licenses l
       LEFT JOIN license_plans p ON p.slug = l.plan_name
       ORDER BY l.created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    res.json(paginatedJson(result.rows.map((r) => formatLicense(r, r.active_devices)), total, page, limit));
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/licenses', async (req, res) => {
  try {
    const { customerName, customerEmail, customerPhone, planName, notes, maxDevices, validationPeriodDays } =
      req.body;

    if (!customerName?.trim()) {
      return res.status(400).json({ error: 'customerName is required' });
    }
    if (!planName?.trim()) {
      return res.status(400).json({ error: 'planName is required' });
    }

    const requestedPlan = String(planName).trim();
    let resolvedPlanName;
    let resolvedMaxDevices;
    let resolvedPeriodDays;

    if (isCustomPlanSlug(requestedPlan)) {
      if (maxDevices == null || validationPeriodDays == null) {
        return res.status(400).json({
          error: 'Custom plan requires maxDevices and validationPeriodDays',
        });
      }
      try {
        resolvedPlanName = CUSTOM_PLAN_SLUG;
        resolvedMaxDevices = parseMaxDevices(maxDevices);
        resolvedPeriodDays = clampValidationPeriodDays(validationPeriodDays);
      } catch (err) {
        return res.status(err.status || 400).json({ error: err.message });
      }
    } else {
      const plan = await getPlanBySlug(requestedPlan);
      if (!plan || !plan.isActive) {
        return res.status(400).json({ error: 'Select a valid active plan' });
      }
      resolvedPlanName = plan.slug;
      resolvedMaxDevices = plan.maxDevices;
      resolvedPeriodDays = plan.validationPeriodDays;
    }

    const license = await createLicenseRecord({
      customerName: customerName.trim(),
      customerEmail,
      customerPhone,
      planName: resolvedPlanName,
      maxDevices: resolvedMaxDevices,
      validationPeriodDays: resolvedPeriodDays,
      notes,
      adminId: req.admin.id,
    });

    await audit(req.admin.id, 'license.create', 'license', license.id, {
      licenseKey: license.license_key,
      planName: license.plan_name,
      maxDevices: license.max_devices,
      custom: isCustomPlanSlug(resolvedPlanName),
    });

    res.status(201).json(formatLicense(license, 0));
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/licenses/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const eventsPage = parsePagination(
      { page: req.query.eventsPage, limit: req.query.eventsLimit ?? req.query.limit },
      { defaultLimit: 15, maxLimit: 50 }
    );
    const validationsPage = parsePagination(
      { page: req.query.validationsPage, limit: req.query.validationsLimit ?? req.query.limit },
      { defaultLimit: 15, maxLimit: 50 }
    );
    const transfersPage = parsePagination(
      { page: req.query.transfersPage, limit: req.query.transfersLimit ?? req.query.limit },
      { defaultLimit: 10, maxLimit: 50 }
    );

    const license = await query(
      `SELECT l.*, p.name AS plan_display_name
       FROM licenses l
       LEFT JOIN license_plans p ON p.slug = l.plan_name
       WHERE l.id = $1`,
      [id]
    );
    if (!license.rows.length) return res.status(404).json({ error: 'License not found' });

    const [devices, eventsCount, events, validationsCount, validations, transfersCount, transfers] =
      await Promise.all([
        query('SELECT * FROM license_devices WHERE license_id = $1 ORDER BY activated_at DESC', [id]),
        query('SELECT COUNT(*)::int AS c FROM license_events WHERE license_id = $1', [id]),
        query(
          `SELECT * FROM license_events WHERE license_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
          [id, eventsPage.limit, eventsPage.offset]
        ),
        query('SELECT COUNT(*)::int AS c FROM validation_history WHERE license_id = $1', [id]),
        query(
          `SELECT * FROM validation_history WHERE license_id = $1 ORDER BY validated_at DESC LIMIT $2 OFFSET $3`,
          [id, validationsPage.limit, validationsPage.offset]
        ),
        query('SELECT COUNT(*)::int AS c FROM device_transfers WHERE license_id = $1', [id]),
        query(
          `SELECT * FROM device_transfers WHERE license_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
          [id, transfersPage.limit, transfersPage.offset]
        ),
      ]);

    const row = license.rows[0];
    res.json({
      license: formatLicense(row, devices.rows.filter((d) => d.status === 'active').length),
      devices: devices.rows.map(formatDevice),
      events: paginatedJson(events.rows, eventsCount.rows[0].c, eventsPage.page, eventsPage.limit),
      validationHistory: paginatedJson(
        validations.rows,
        validationsCount.rows[0].c,
        validationsPage.page,
        validationsPage.limit
      ),
      transfers: paginatedJson(
        transfers.rows,
        transfersCount.rows[0].c,
        transfersPage.page,
        transfersPage.limit
      ),
    });
  } catch (error) {
    sendError(res, error);
  }
});

router.patch('/licenses/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { customerName, customerEmail, customerPhone, notes, planName, maxDevices, validationPeriodDays } =
      req.body;

    const current = await query('SELECT * FROM licenses WHERE id = $1', [id]);
    if (!current.rows.length) return res.status(404).json({ error: 'License not found' });
    const row = current.rows[0];

    let nextPlanSlug = null;
    let nextMaxDevices = null;
    let nextPeriodDays = null;

    const switchingPlan = planName != null;
    const targetSlug = switchingPlan ? String(planName).trim() : row.plan_name;
    const targetIsCustom = isCustomPlanSlug(targetSlug);
    const currentlyCustom = isCustomPlanSlug(row.plan_name);

    if (switchingPlan && !targetIsCustom) {
      const plan = await getPlanBySlug(targetSlug);
      // Allow inactive plans on detail reassignment so admins can restore a prior plan
      if (!plan) {
        return res.status(400).json({ error: 'Select a valid plan' });
      }

      const activeCount = await countActiveDevices(id);
      if (activeCount > plan.maxDevices) {
        return res.status(400).json({
          error: `Plan allows ${plan.maxDevices} device(s) but this license has ${activeCount} active. Deactivate devices first.`,
        });
      }

      nextPlanSlug = plan.slug;
      nextMaxDevices = plan.maxDevices;
      nextPeriodDays = plan.validationPeriodDays;
    } else if (switchingPlan && targetIsCustom) {
      if (maxDevices == null || validationPeriodDays == null) {
        return res.status(400).json({
          error: 'Custom plan requires maxDevices and validationPeriodDays',
        });
      }
      try {
        nextPlanSlug = CUSTOM_PLAN_SLUG;
        nextMaxDevices = parseMaxDevices(maxDevices);
        nextPeriodDays = clampValidationPeriodDays(validationPeriodDays);
      } catch (err) {
        return res.status(err.status || 400).json({ error: err.message });
      }

      const activeCount = await countActiveDevices(id);
      if (activeCount > nextMaxDevices) {
        return res.status(400).json({
          error: `Cannot set max devices to ${nextMaxDevices}: license has ${activeCount} active device(s)`,
        });
      }
    } else if (!switchingPlan && currentlyCustom) {
      // Stay on custom — allow updating limits only
      if (maxDevices != null) {
        try {
          nextMaxDevices = parseMaxDevices(maxDevices);
        } catch (err) {
          return res.status(err.status || 400).json({ error: err.message });
        }
        const activeCount = await countActiveDevices(id);
        if (activeCount > nextMaxDevices) {
          return res.status(400).json({
            error: `Cannot set max devices to ${nextMaxDevices}: license has ${activeCount} active device(s)`,
          });
        }
      }
      if (validationPeriodDays != null) {
        nextPeriodDays = clampValidationPeriodDays(validationPeriodDays);
      }
    } else if (maxDevices != null || validationPeriodDays != null) {
      return res.status(400).json({
        error:
          'Device limit and validation period come from the plan. Switch to Custom plan to set your own limits, or assign another plan.',
      });
    }

    const result = await query(
      `UPDATE licenses SET
         customer_name = COALESCE($2, customer_name),
         customer_email = COALESCE($3, customer_email),
         customer_phone = COALESCE($4, customer_phone),
         notes = COALESCE($5, notes),
         plan_name = COALESCE($6, plan_name),
         max_devices = COALESCE($7, max_devices),
         validation_period_days = COALESCE($8, validation_period_days),
         updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [
        id,
        customerName ?? null,
        customerEmail ?? null,
        customerPhone ?? null,
        notes ?? null,
        nextPlanSlug,
        nextMaxDevices,
        nextPeriodDays,
      ]
    );

    if (!result.rows.length) return res.status(404).json({ error: 'License not found' });

    await audit(req.admin.id, 'license.update', 'license', id, {
      ...req.body,
      appliedPlan: nextPlanSlug || row.plan_name,
    });

    const withPlan = await query(
      `SELECT l.*, p.name AS plan_display_name
       FROM licenses l
       LEFT JOIN license_plans p ON p.slug = l.plan_name
       WHERE l.id = $1`,
      [id]
    );
    const activeDevices = await countActiveDevices(id);
    res.json(formatLicense(withPlan.rows[0], activeDevices));
  } catch (error) {
    sendError(res, error);
  }
});

/**
 * POST /renew - Manual renewal approval after payment verification.
 * Extends current_validation_until only — does not overwrite the plan period.
 */
router.post('/licenses/:id/renew', async (req, res) => {
  try {
    const { id } = req.params;
    const { days, notes } = req.body;

    const renewResult = await withTransaction(async (client) => {
      const license = await client.query('SELECT * FROM licenses WHERE id = $1 FOR UPDATE', [id]);
      if (!license.rows.length) {
        const err = new Error('License not found');
        err.status = 404;
        throw err;
      }

      const row = license.rows[0];
      if (row.status === 'blocked') {
        const err = new Error('Unblock license before renewing');
        err.status = 400;
        throw err;
      }

      const periodDays = clampValidationPeriodDays(
        days ?? row.validation_period_days ?? DEFAULT_VALIDATION_PERIOD_DAYS
      );
      const now = new Date();
      const previousUntil = new Date(row.current_validation_until);
      const baseDate = previousUntil > now ? previousUntil : now;
      const newUntil = new Date(baseDate);
      newUntil.setDate(newUntil.getDate() + periodDays);

      const updated = await client.query(
        `UPDATE licenses SET
           current_validation_until = $2,
           status = 'active',
           token_epoch = COALESCE(token_epoch, 1) + 1,
           updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [id, newUntil.toISOString()]
      );

      return {
        row,
        updated: updated.rows[0],
        periodDays,
        newUntil: newUntil.toISOString(),
      };
    });

    const { row, updated, periodDays, newUntil } = renewResult;

    try {
      await logLicenseEvent(id, 'renewed', {
        adminId: req.admin.id,
        details: {
          previousUntil: row.current_validation_until,
          newUntil,
          days: periodDays,
          notes,
        },
      });
      await audit(req.admin.id, 'license.renew', 'license', id, {
        previousUntil: row.current_validation_until,
        newUntil,
        days: periodDays,
      });
    } catch (logError) {
      console.error('Renew succeeded but audit/event logging failed:', logError.message);
    }

    const withPlan = await query(
      `SELECT l.*, p.name AS plan_display_name
       FROM licenses l
       LEFT JOIN license_plans p ON p.slug = l.plan_name
       WHERE l.id = $1`,
      [id]
    );
    const activeDevices = await countActiveDevices(id);
    res.json({
      license: formatLicense(withPlan.rows[0] || updated, activeDevices),
      message: 'Renewal approved. Devices will receive updated token on next online validation.',
    });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/licenses/:id/block', async (req, res) => {
  try {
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
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/licenses/:id/unblock', async (req, res) => {
  try {
    const { id } = req.params;

    const result = await query(
      `UPDATE licenses SET
         status = CASE
           WHEN first_activated_at IS NULL THEN 'pending'
           ELSE 'active'
         END,
         blocked_at = NULL,
         blocked_reason = NULL,
         updated_at = NOW()
       WHERE id = $1 RETURNING *`,
      [id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'License not found' });

    await logLicenseEvent(id, 'unblocked', { adminId: req.admin.id });
    await audit(req.admin.id, 'license.unblock', 'license', id, {});

    const activeDevices = await countActiveDevices(id);
    res.json(formatLicense(result.rows[0], activeDevices));
  } catch (error) {
    sendError(res, error);
  }
});

/**
 * POST /transfer-device - Deactivate old device slot for new machine
 */
router.post('/licenses/:id/transfer-device', async (req, res) => {
  try {
    const { id } = req.params;
    const { oldDeviceId, reason } = req.body;

    if (!oldDeviceId) return res.status(400).json({ error: 'oldDeviceId is required' });

    const activeDevices = await withTransaction(async (client) => {
      await client.query('SELECT id FROM licenses WHERE id = $1 FOR UPDATE', [id]);

      const device = await client.query(
        `SELECT * FROM license_devices WHERE license_id = $1 AND device_id = $2 AND status = 'active'`,
        [id, oldDeviceId]
      );
      if (!device.rows.length) {
        const err = new Error('Active device not found');
        err.status = 404;
        throw err;
      }

      const old = device.rows[0];
      await client.query(
        `UPDATE license_devices SET status = 'deactivated', deactivated_at = NOW() WHERE id = $1`,
        [old.id]
      );

      await client.query(
        `UPDATE licenses SET
           token_epoch = COALESCE(token_epoch, 1) + 1,
           updated_at = NOW()
         WHERE id = $1`,
        [id]
      );

      await client.query(
        `INSERT INTO device_transfers (license_id, old_device_id, old_fingerprint_hash, transferred_by, reason)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, oldDeviceId, old.fingerprint_hash, req.admin.id, reason || 'Device transfer']
      );

      const count = await client.query(
        `SELECT COUNT(*)::int AS c FROM license_devices WHERE license_id = $1 AND status = 'active'`,
        [id]
      );
      return count.rows[0].c;
    });

    await logLicenseEvent(id, 'device_deactivated', {
      adminId: req.admin.id,
      deviceId: oldDeviceId,
      details: { reason, transfer: true },
    });

    await audit(req.admin.id, 'license.transfer_device', 'license', id, { oldDeviceId, reason });

    res.json({
      success: true,
      message: 'Device slot freed. Customer can activate on new computer with same license key.',
      activeDevices,
    });
  } catch (error) {
    sendError(res, error);
  }
});

router.post('/licenses/:licenseId/devices/:deviceId/deactivate', async (req, res) => {
  try {
    const { licenseId, deviceId } = req.params;
    const { reason } = req.body;

    const activeDevices = await withTransaction(async (client) => {
      await client.query('SELECT id FROM licenses WHERE id = $1 FOR UPDATE', [licenseId]);

      const device = await client.query(
        `SELECT * FROM license_devices WHERE license_id = $1 AND device_id = $2 AND status = 'active'`,
        [licenseId, deviceId]
      );
      if (!device.rows.length) {
        const err = new Error('Active device not found');
        err.status = 404;
        throw err;
      }

      await client.query(
        `UPDATE license_devices SET status = 'deactivated', deactivated_at = NOW() WHERE id = $1`,
        [device.rows[0].id]
      );

      await client.query(
        `UPDATE licenses SET
           token_epoch = COALESCE(token_epoch, 1) + 1,
           updated_at = NOW()
         WHERE id = $1`,
        [licenseId]
      );

      const count = await client.query(
        `SELECT COUNT(*)::int AS c FROM license_devices WHERE license_id = $1 AND status = 'active'`,
        [licenseId]
      );
      return { count: count.rows[0].c, deviceRowId: device.rows[0].id };
    });

    await logLicenseEvent(licenseId, 'device_deactivated', {
      adminId: req.admin.id,
      deviceId,
      details: { reason },
    });

    await audit(req.admin.id, 'device.deactivate', 'license_device', activeDevices.deviceRowId, {
      deviceId,
      reason,
    });

    res.json({ success: true, activeDevices: activeDevices.count });
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/devices', async (req, res) => {
  try {
    const { licenseId, status } = req.query;
    const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 100 });

    let where = ' WHERE 1=1';
    const params = [];

    if (licenseId) {
      params.push(licenseId);
      where += ` AND d.license_id = $${params.length}`;
    }
    if (status) {
      params.push(status);
      where += ` AND d.status = $${params.length}`;
    }

    const countResult = await query(
      `SELECT COUNT(*)::int AS c FROM license_devices d JOIN licenses l ON l.id = d.license_id${where}`,
      params
    );
    const total = countResult.rows[0].c;

    const listParams = [...params, limit, offset];
    const result = await query(
      `SELECT d.*, l.license_key, l.customer_name, l.plan_name, l.max_devices
       FROM license_devices d
       JOIN licenses l ON l.id = d.license_id
       ${where}
       ORDER BY d.last_seen_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      listParams
    );

    res.json(
      paginatedJson(
        result.rows.map((d) => ({
          ...formatDevice(d),
          licenseKey: d.license_key,
          customerName: d.customer_name,
          planName: d.plan_name,
          maxDevices: d.max_devices,
        })),
        total,
        page,
        limit
      )
    );
  } catch (error) {
    sendError(res, error);
  }
});

router.get('/audit-logs', async (req, res) => {
  try {
    const { page, limit, offset } = parsePagination(req.query, { defaultLimit: 25, maxLimit: 100 });

    const countResult = await query('SELECT COUNT(*)::int AS c FROM audit_logs');
    const total = countResult.rows[0].c;

    const result = await query(
      `SELECT al.*, au.email AS admin_email FROM audit_logs al
       LEFT JOIN admin_users au ON au.id = al.admin_id
       ORDER BY al.created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    res.json(paginatedJson(result.rows, total, page, limit));
  } catch (error) {
    sendError(res, error);
  }
});

async function audit(adminId, action, entityType, entityId, details) {
  try {
    await query(
      `INSERT INTO audit_logs (admin_id, action, entity_type, entity_id, details) VALUES ($1, $2, $3, $4, $5::jsonb)`,
      [adminId, action, entityType, entityId, JSON.stringify(details)]
    );
  } catch (error) {
    console.error('Audit log failed:', action, error.message);
  }
}

export default router;
