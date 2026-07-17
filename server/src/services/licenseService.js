import { v4 as uuidv4 } from 'uuid';
import { query } from '../db/pool.js';
import { signLicenseToken } from './licenseToken.js';
import { hashFingerprint, normalizeLicenseKey } from './licenseKey.js';

export async function getLicenseByKey(licenseKey) {
  const key = normalizeLicenseKey(licenseKey);
  const result = await query('SELECT * FROM licenses WHERE license_key = $1', [key]);
  return result.rows[0] || null;
}

export async function countActiveDevices(licenseId) {
  const result = await query(
    `SELECT COUNT(*)::int AS c FROM license_devices
     WHERE license_id = $1 AND status = 'active'`,
    [licenseId]
  );
  return result.rows[0].c;
}

export async function getActiveDevice(licenseId, deviceId) {
  const result = await query(
    `SELECT * FROM license_devices
     WHERE license_id = $1 AND device_id = $2 AND status = 'active'`,
    [licenseId, deviceId]
  );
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

export async function issueTokenForDevice(license, deviceRow) {
  const { token, jti } = await signLicenseToken({
    licenseId: license.id,
    licenseKey: license.license_key,
    deviceId: deviceRow.device_id,
    fingerprintHash: deviceRow.fingerprint_hash,
    maxDevices: license.max_devices,
    planName: license.plan_name,
    nextValidationAt: license.current_validation_until,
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
    planName: license.plan_name,
    activeDevices: await countActiveDevices(license.id),
  };
}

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
  const existing = await getActiveDevice(license.id, deviceId);

  if (existing) {
    if (existing.fingerprint_hash !== fpHash) {
      const err = new Error('Device fingerprint mismatch. Contact support for device transfer.');
      err.status = 403;
      throw err;
    }
    return existing;
  }

  const activeCount = await countActiveDevices(license.id);
  if (activeCount >= license.max_devices) {
    const err = new Error(
      `Device limit reached (${license.max_devices}). Deactivate a device or upgrade your plan.`
    );
    err.status = 403;
    throw err;
  }

  const insert = await query(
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

  if (!license.first_activated_at) {
    await query(
      `UPDATE licenses SET status = 'active', first_activated_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [license.id]
    );
  }

  await logLicenseEvent(license.id, 'device_activated', {
    deviceId,
    details: { deviceLabel, hostname, platform },
  });

  return insert.rows[0];
}

export function formatLicense(license, activeDeviceCount) {
  return {
    id: license.id,
    licenseKey: license.license_key,
    customerName: license.customer_name,
    customerEmail: license.customer_email,
    customerPhone: license.customer_phone,
    planName: license.plan_name,
    maxDevices: license.max_devices,
    validationPeriodDays: license.validation_period_days,
    currentValidationUntil: license.current_validation_until,
    status: license.status,
    blockedAt: license.blocked_at,
    blockedReason: license.blocked_reason,
    notes: license.notes,
    firstActivatedAt: license.first_activated_at,
    activeDeviceCount: activeDeviceCount ?? undefined,
    createdAt: license.created_at,
    updatedAt: license.updated_at,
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
  const { generateLicenseKey } = await import('./licenseKey.js');
  const licenseKey = generateLicenseKey();
  const days = validationPeriodDays ?? 30;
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
