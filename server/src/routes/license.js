import { Router } from 'express';
import { z } from 'zod';
import { getPublicKeyPem } from '../services/licenseToken.js';
import { requirePosKey } from '../middleware/auth.js';
import { normalizeLicenseKey, isValidLicenseKeyFormat, hashFingerprint } from '../services/licenseKey.js';
import {
  getLicenseByKey,
  assertLicenseUsable,
  assertValidationWindowOpen,
  registerDeviceOnLicense,
  issueTokenForDevice,
  getActiveDevice,
  countActiveDevices,
  logLicenseEvent,
  logValidation,
  formatLicense,
  formatDevice,
} from '../services/licenseService.js';
import { query } from '../db/pool.js';

const router = Router();

const activateSchema = z.object({
  licenseKey: z.string().min(8),
  deviceId: z.string().min(16),
  fingerprintHash: z.string().min(32),
  deviceLabel: z.string().max(100).optional(),
  hostname: z.string().max(255).optional(),
  platform: z.string().max(50).optional(),
  appVersion: z.string().max(50).optional(),
  fingerprintMeta: z.record(z.unknown()).optional(),
});

const validateSchema = z.object({
  licenseKey: z.string().min(8),
  deviceId: z.string().min(16),
  fingerprintHash: z.string().min(32),
  appVersion: z.string().max(50).optional(),
});

router.get('/public-key', (_req, res) => {
  res.type('text/plain').send(getPublicKeyPem());
});

/**
 * POST /activate
 * First-time or re-activation with license key on a device.
 */
router.post('/activate', requirePosKey, async (req, res) => {
  try {
    const body = activateSchema.parse(req.body);
    const licenseKey = normalizeLicenseKey(body.licenseKey);

    if (!isValidLicenseKeyFormat(licenseKey)) {
      return res.status(400).json({ error: 'Invalid license key format' });
    }

    const license = await getLicenseByKey(licenseKey);
    assertLicenseUsable(license);
    assertValidationWindowOpen(license);

    const deviceRow = await registerDeviceOnLicense(license, {
      deviceId: body.deviceId,
      fingerprintHash: body.fingerprintHash,
      deviceLabel: body.deviceLabel,
      hostname: body.hostname,
      platform: body.platform,
      appVersion: body.appVersion,
      fingerprintMeta: body.fingerprintMeta,
    });

    const freshLicense = (await getLicenseByKey(licenseKey)) || license;
    const tokenPayload = await issueTokenForDevice(freshLicense, deviceRow);

    await logLicenseEvent(freshLicense.id, 'activated', {
      deviceId: body.deviceId,
      details: { hostname: body.hostname, platform: body.platform },
    });

    res.status(201).json({
      success: true,
      license: formatLicense(freshLicense, tokenPayload.activeDevices),
      device: formatDevice(deviceRow),
      token: tokenPayload.token,
      nextValidationAt: tokenPayload.nextValidationAt,
      maxDevices: tokenPayload.maxDevices,
      activeDevices: tokenPayload.activeDevices,
    });
  } catch (error) {
    const status = error.status || (error.name === 'ZodError' ? 400 : 500);
    const payload = { error: error.message || 'Activation failed' };
    if (error.requiresRenewal) payload.requiresRenewal = true;
    res.status(status).json(payload);
  }
});

/**
 * POST /validate
 * Required after nextValidationAt — server issues a new token if window still open.
 */
router.post('/validate', requirePosKey, async (req, res) => {
  try {
    const body = validateSchema.parse(req.body);
    const licenseKey = normalizeLicenseKey(body.licenseKey);
    const fpHash = hashFingerprint(body.fingerprintHash);

    const license = await getLicenseByKey(licenseKey);
    assertLicenseUsable(license);

    const deviceRow = await getActiveDevice(license.id, body.deviceId);
    if (!deviceRow) {
      return res.status(403).json({ error: 'Device not registered for this license. Activate first.' });
    }

    if (deviceRow.fingerprint_hash !== fpHash) {
      await logValidation({
        licenseId: license.id,
        deviceId: body.deviceId,
        previousUntil: license.current_validation_until,
        newUntil: null,
        result: 'rejected',
        clientIp: req.ip,
        details: { reason: 'fingerprint_mismatch' },
      });
      return res.status(403).json({ error: 'Device fingerprint mismatch' });
    }

    const previousUntil = license.current_validation_until;
    const now = new Date();
    const validationUntil = new Date(license.current_validation_until);

    // Validation window ended — admin must approve renewal before a new token is issued
    if (validationUntil < now) {
      await logValidation({
        licenseId: license.id,
        deviceId: body.deviceId,
        previousUntil,
        newUntil: null,
        result: 'rejected',
        clientIp: req.ip,
        details: { reason: 'awaiting_renewal' },
      });
      return res.status(403).json({
        error: 'Validation period expired. Contact support for renewal approval.',
        requiresRenewal: true,
      });
    }

    await query(
      `UPDATE license_devices SET last_seen_at = NOW(), app_version = COALESCE($2, app_version)
       WHERE id = $1`,
      [deviceRow.id, body.appVersion || null]
    );

    const tokenPayload = await issueTokenForDevice(license, deviceRow);

    await logValidation({
      licenseId: license.id,
      deviceId: body.deviceId,
      previousUntil,
      newUntil: license.current_validation_until,
      result: 'success',
      clientIp: req.ip,
      details: { extended: false },
    });

    await logLicenseEvent(license.id, 'validated', {
      deviceId: body.deviceId,
      details: { nextValidationAt: tokenPayload.nextValidationAt },
    });

    res.json({
      success: true,
      token: tokenPayload.token,
      nextValidationAt: tokenPayload.nextValidationAt,
      maxDevices: tokenPayload.maxDevices,
      activeDevices: tokenPayload.activeDevices,
      planName: tokenPayload.planName,
    });
  } catch (error) {
    const status = error.status || (error.name === 'ZodError' ? 400 : 500);
    res.status(status).json({ error: error.message || 'Validation failed' });
  }
});

/**
 * GET /license/:licenseKey — POS can check license status (optional online check)
 */
router.get('/license/:licenseKey', requirePosKey, async (req, res) => {
  try {
    const licenseKey = normalizeLicenseKey(req.params.licenseKey);
    const license = await getLicenseByKey(licenseKey);
    if (!license) return res.status(404).json({ error: 'License not found' });

    const activeDevices = await countActiveDevices(license.id);
    res.json({
      license: formatLicense(license, activeDevices),
      requiresValidation: new Date(license.current_validation_until) <= new Date(),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
