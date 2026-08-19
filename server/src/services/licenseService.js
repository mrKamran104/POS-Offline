import { query, withTransaction } from '../db/pool.js';
import { signLicenseToken } from './licenseToken.js';
import { hashFingerprint, normalizeLicenseKey, isCustomPlanSlug } from './licenseKey.js';

export async function getLicenseByKey(licenseKey) {
  const key = normalizeLicenseKey(licenseKey);
  const result = await query('SELECT * FROM licenses WHERE license_key = $1', [key]);
  return result.rows[0] || null;
}

export async function countActiveDevices(licenseId, client = null) {
  const sql = `SELECT COUNT(*)::int AS c FROM license_devices
     WHERE license_id = $1 AND status = 'active'`;
  const result = client ? await client.query(sql, [licenseId]) : await query(sql, [licenseId]);
  return result.rows[0].c;
}

/**
 * How many main PCs may bind this key online.
 * Extra LAN tills do not activate here — they use JWT maxDevices / maxTills.
 * Default 1 so a 2-till shop cannot give the key to a second shop.
 * Override with LICENSE_MAX_ACTIVATIONS only if you truly sell multiple main PCs.
 */
export function maxOnlineActivations() {
  const n = Number(process.env.LICENSE_MAX_ACTIVATIONS);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(5, Math.floor(n));
}

function assertActivationSlotAvailable(activeCount) {
  const max = maxOnlineActivations();
  if (activeCount >= max) {
    const err = new Error(
      'This license is already activated on another PC. Deactivate that device or request a transfer. Extra tills do not need a second activation.'
    );
    err.status = 403;
    throw err;
  }
}

export async function getActiveDevice(licenseId, deviceId) {
  const result = await query(
    `SELECT * FROM license_devices
     WHERE license_id = $1 AND device_id = $2 AND status = 'active'`,
    [licenseId, deviceId]
  );
  return result.rows[0] || null;
}

export async function getDeviceRow(licenseId, deviceId, client = null) {
  const sql = `SELECT * FROM license_devices
     WHERE license_id = $1 AND device_id = $2`;
  const result = client
    ? await client.query(sql, [licenseId, deviceId])
    : await query(sql, [licenseId, deviceId]);
  return result.rows[0] || null;
}

export async function logLicenseEvent(licenseId, eventType, { deviceId, adminId, details } = {}) {
  await query(
    `INSERT INTO license_events (license_id, event_type, device_id, admin_id, details)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [licenseId, eventType, deviceId || null, adminId || null, JSON.stringify(details || {})]
  );
}

export async function logValidation({
  licenseId,
  deviceId,
  previousUntil,
  newUntil,
  result,
  clientIp,
  details,
}) {
  await query(
    `INSERT INTO validation_history
     (license_id, device_id, previous_validation_until, new_validation_until, result, client_ip, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      licenseId,
      deviceId,
      previousUntil || null,
      newUntil || null,
      result,
      clientIp || null,
      JSON.stringify(details || {}),
    ]
  );
}

export function assertLicenseUsable(license) {
  if (!license) {
    const err = new Error('Invalid license key');
    err.status = 404;
    throw err;
  }
  if (license.status === 'blocked') {
    const err = new Error(license.blocked_reason || 'License is blocked. Contact support.');
    err.status = 403;
    throw err;
  }
  if (license.status === 'expired') {
    const err = new Error('License has expired. Contact support for renewal.');
    err.status = 403;
    throw err;
  }
}

/** Reject activate/validate when the offline validation window has ended (admin must renew). */
export function assertValidationWindowOpen(license) {
  if (!license?.current_validation_until) return;
  const until = new Date(license.current_validation_until);
  if (until <= new Date()) {
    const err = new Error('Validation period expired. Contact support for renewal approval.');
    err.status = 403;
    err.requiresRenewal = true;
    throw err;
  }
}

export async function issueTokenForDevice(license, deviceRow) {
  const displayPlan = isCustomPlanSlug(license.plan_name) ? 'Custom' : license.plan_name;
  const { token, jti } = await signLicenseToken({
    licenseId: license.id,
    licenseKey: license.license_key,
    deviceId: deviceRow.device_id,
    fingerprintHash: deviceRow.fingerprint_hash,
    maxDevices: license.max_devices,
    planName: displayPlan,
    nextValidationAt: license.current_validation_until,
    tokenEpoch: license.token_epoch ?? 1,
  });

  await query(
    `UPDATE license_devices SET last_validated_at = NOW(), last_seen_at = NOW() WHERE id = $1`,
    [deviceRow.id]
  );

  return {
    token,
    jti,
    nextValidationAt: license.current_validation_until,
    maxDevices: license.max_devices,
    maxTills: license.max_devices,
    planName: displayPlan,
    tokenEpoch: license.token_epoch ?? 1,
    activeDevices: await countActiveDevices(license.id),
  };
}

/**
 * Register or re-activate a device under a license.
 * Uses a transaction + row lock to avoid activation races, and UPSERTs deactivated rows.
 * Cap is maxOnlineActivations() (default 1), not max_devices (shop till seats).
 */
export async function registerDeviceOnLicense(license, payload) {
  const {
    deviceId,
    fingerprintHash,
    deviceLabel,
    hostname,
    platform,
    appVersion,
    fingerprintMeta,
  } = payload;

  const fpHash = hashFingerprint(fingerprintHash);

  return withTransaction(async (client) => {
    await client.query('SELECT id FROM licenses WHERE id = $1 FOR UPDATE', [license.id]);

    const existing = await getDeviceRow(license.id, deviceId, client);

    if (existing) {
      if (existing.status === 'active') {
        if (existing.fingerprint_hash !== fpHash) {
          const err = new Error('Device fingerprint mismatch. Contact support for device transfer.');
          err.status = 403;
          throw err;
        }
        const updated = await client.query(
          `UPDATE license_devices SET
             device_label = COALESCE($2, device_label),
             hostname = COALESCE($3, hostname),
             platform = COALESCE($4, platform),
             app_version = COALESCE($5, app_version),
             fingerprint_meta = COALESCE($6::jsonb, fingerprint_meta),
             last_seen_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [
            existing.id,
            deviceLabel || null,
            hostname || null,
            platform || null,
            appVersion || null,
            fingerprintMeta !== undefined ? JSON.stringify(fingerprintMeta) : null,
          ]
        );
        return updated.rows[0];
      }

      // Deactivated row for same device_id — reactivate if under limit
      const activeCount = await countActiveDevices(license.id, client);
      assertActivationSlotAvailable(activeCount);

      const reactivated = await client.query(
        `UPDATE license_devices SET
           status = 'active',
           fingerprint_hash = $2,
           device_label = COALESCE($3, device_label),
           hostname = COALESCE($4, hostname),
           platform = COALESCE($5, platform),
           app_version = COALESCE($6, app_version),
           fingerprint_meta = COALESCE($7::jsonb, fingerprint_meta),
           deactivated_at = NULL,
           activated_at = NOW(),
           last_seen_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          existing.id,
          fpHash,
          deviceLabel || null,
          hostname || null,
          platform || null,
          appVersion || null,
          fingerprintMeta !== undefined ? JSON.stringify(fingerprintMeta) : null,
        ]
      );

      await client.query(
        `INSERT INTO license_events (license_id, event_type, device_id, admin_id, details)
         VALUES ($1, $2, $3, NULL, $4::jsonb)`,
        [
          license.id,
          'device_reactivated',
          deviceId,
          JSON.stringify({ deviceLabel, hostname, platform }),
        ]
      );

      return reactivated.rows[0];
    }

    const activeCount = await countActiveDevices(license.id, client);
    assertActivationSlotAvailable(activeCount);

    let insert;
    try {
      insert = await client.query(
        `INSERT INTO license_devices
         (license_id, device_id, fingerprint_hash, device_label, hostname, platform, app_version, fingerprint_meta)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
         RETURNING *`,
        [
          license.id,
          deviceId,
          fpHash,
          deviceLabel || null,
          hostname || null,
          platform || null,
          appVersion || null,
          JSON.stringify(fingerprintMeta || {}),
        ]
      );
    } catch (err) {
      if (err.code === '23505') {
        const conflict = new Error('Device registration conflict. Retry activation.');
        conflict.status = 409;
        throw conflict;
      }
      throw err;
    }

    if (!license.first_activated_at) {
      await client.query(
        `UPDATE licenses SET status = 'active', first_activated_at = NOW(), updated_at = NOW() WHERE id = $1`,
        [license.id]
      );
    }

    await client.query(
      `INSERT INTO license_events (license_id, event_type, device_id, admin_id, details)
       VALUES ($1, $2, $3, NULL, $4::jsonb)`,
      [
        license.id,
        'device_activated',
        deviceId,
        JSON.stringify({ deviceLabel, hostname, platform }),
      ]
    );

    return insert.rows[0];
  });
}

export function formatLicense(license, activeDeviceCount) {
  const isCustom = isCustomPlanSlug(license.plan_name);
  return {
    id: license.id,
    licenseKey: license.license_key,
    customerName: license.customer_name,
    customerEmail: license.customer_email,
    customerPhone: license.customer_phone,
    planName: license.plan_name,
    planDisplayName: isCustom ? 'Custom' : license.plan_display_name || license.plan_name,
    isCustomPlan: isCustom,
    maxDevices: license.max_devices,
    maxTills: license.max_devices,
    validationPeriodDays: license.validation_period_days,
    currentValidationUntil: license.current_validation_until,
    status: license.status,
    tokenEpoch: license.token_epoch ?? 1,
    blockedAt: license.blocked_at,
    blockedReason: license.blocked_reason,
    notes: license.notes,
    firstActivatedAt: license.first_activated_at,
    activeDeviceCount: activeDeviceCount ?? undefined,
    createdAt: license.created_at,
    updatedAt: license.updated_at,
  };
}

/** POS-facing status — no email/phone/notes. */
export function formatLicensePublic(license, activeDeviceCount) {
  const isCustom = isCustomPlanSlug(license.plan_name);
  return {
    id: license.id,
    licenseKey: license.license_key,
    planName: isCustom ? 'Custom' : license.plan_name,
    maxDevices: license.max_devices,
    maxTills: license.max_devices,
    validationPeriodDays: license.validation_period_days,
    currentValidationUntil: license.current_validation_until,
    status: license.status,
    tokenEpoch: license.token_epoch ?? 1,
    activeDeviceCount: activeDeviceCount ?? undefined,
  };
}

/** Activate response: public fields + customer display name only. */
export function formatLicenseForPos(license, activeDeviceCount) {
  return {
    ...formatLicensePublic(license, activeDeviceCount),
    customerName: license.customer_name,
  };
}

export function formatDevice(d) {
  return {
    id: d.id,
    licenseId: d.license_id,
    deviceId: d.device_id,
    fingerprintHash: d.fingerprint_hash,
    deviceLabel: d.device_label,
    hostname: d.hostname,
    platform: d.platform,
    appVersion: d.app_version,
    status: d.status,
    activatedAt: d.activated_at,
    deactivatedAt: d.deactivated_at,
    lastSeenAt: d.last_seen_at,
    lastValidatedAt: d.last_validated_at,
  };
}

export async function createLicenseRecord({
  customerName,
  customerEmail,
  customerPhone,
  planName,
  maxDevices,
  validationPeriodDays,
  notes,
  adminId,
}) {
  const { generateLicenseKey, clampValidationPeriodDays, DEFAULT_VALIDATION_PERIOD_DAYS } =
    await import('./licenseKey.js');
  const licenseKey = generateLicenseKey();
  const days = clampValidationPeriodDays(validationPeriodDays ?? DEFAULT_VALIDATION_PERIOD_DAYS);
  const validationUntil = new Date();
  validationUntil.setDate(validationUntil.getDate() + days);

  const result = await query(
    `INSERT INTO licenses
     (license_key, customer_name, customer_email, customer_phone, plan_name, max_devices,
      validation_period_days, current_validation_until, status, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending', $9)
     RETURNING *`,
    [
      licenseKey,
      customerName,
      customerEmail || null,
      customerPhone || null,
      planName || 'standard',
      maxDevices ?? 1,
      days,
      validationUntil.toISOString(),
      notes || null,
    ]
  );

  const license = result.rows[0];
  await logLicenseEvent(license.id, 'license_created', { adminId, details: { licenseKey } });
  return license;
}
