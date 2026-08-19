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
  formatLicenseForPos,
  formatLicensePublic,
  formatDevice,
} from '../services/licenseService.js';
import { query } from '../db/pool.js';
import { sendRouteError } from '../utils/httpErrors.js';

const router = Router();

const activateSchema = z.object({
  licenseKey: z.string().min(8),
  deviceId: z.string().min(16).max(128),
  fingerprintHash: z.string().regex(/^[a-f0-9]{64}$/i, 'fingerprintHash must be 64 hex characters'),
  deviceLabel: z.string().max(100).optional(),
  hostname: z.string().max(255).optional(),
  platform: z.string().max(50).optional(),
  appVersion: z.string().max(50).optional(),
  fingerprintMeta: z.record(z.unknown()).optional(),
});

const validateSchema = z.object({
  licenseKey: z.string().min(8),
  deviceId: z.string().min(16).max(128),
  fingerprintHash: z.string().regex(/^[a-f0-9]{64}$/i, 'fingerprintHash must be 64 hex characters'),
  appVersion: z.string().max(50).optional(),
});

router.get('/public-key', requirePosKey, (_req, res) => {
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
      license: formatLicenseForPos(freshLicense, tokenPayload.activeDevices),
      device: formatDevice(deviceRow),
      token: tokenPayload.token,
      nextValidationAt: tokenPayload.nextValidationAt,
      maxDevices: tokenPayload.maxDevices,
      maxTills: tokenPayload.maxTills,
      tokenEpoch: tokenPayload.tokenEpoch,
      activeDevices: tokenPayload.activeDevices,
    });
  } catch (error) {
    sendRouteError(res, error, 'Activation failed');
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

    if (validationUntil <= now) {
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
      maxTills: tokenPayload.maxTills,
      activeDevices: tokenPayload.activeDevices,
      planName: tokenPayload.planName,
      tokenEpoch: tokenPayload.tokenEpoch,
    });
  } catch (error) {
    sendRouteError(res, error, 'Validation failed');
  }
});

/**
 * GET /license/:licenseKey — POS status check (no PII)
 */
router.get('/license/:licenseKey', requirePosKey, async (req, res) => {
  try {
    const licenseKey = normalizeLicenseKey(req.params.licenseKey);
    const license = await getLicenseByKey(licenseKey);
    if (!license) return res.status(404).json({ error: 'License not found' });

    const activeDevices = await countActiveDevices(license.id);
    res.json({
      license: formatLicensePublic(license, activeDevices),
      requiresValidation: new Date(license.current_validation_until) <= new Date(),
    });
  } catch (error) {
    sendRouteError(res, error, 'Failed to load license');
  }
});

export default router;
