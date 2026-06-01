import { Router } from 'express';
import { getPublicKeyPem } from '../services/licenseToken.js';
import { query } from '../db/pool.js';
import { requirePosKey } from '../middleware/auth.js';

const router = Router();

router.get('/public-key', (req, res) => {
  res.type('text/plain').send(getPublicKeyPem());
});

/** POS app calls this on first install / startup */
router.post('/devices/register', requirePosKey, async (req, res) => {
  try {
    const { deviceId, shopName, hostname, platform, appVersion, fingerprintMeta } = req.body;

    if (!deviceId || deviceId.length < 16) {
      return res.status(400).json({ error: 'deviceId is required' });
    }

    const existing = await query('SELECT * FROM devices WHERE device_id = $1', [deviceId]);

    if (existing.rows.length > 0) {
      await query(
        `UPDATE devices SET last_seen_at = NOW(), hostname = COALESCE($2, hostname),
         platform = COALESCE($3, platform), app_version = COALESCE($4, app_version),
         fingerprint_meta = COALESCE($5::jsonb, fingerprint_meta),
         shop_name = COALESCE($6, shop_name)
         WHERE device_id = $1`,
        [
          deviceId,
          hostname || null,
          platform || null,
          appVersion || null,
          fingerprintMeta ? JSON.stringify(fingerprintMeta) : null,
          shopName || null,
        ]
      );
      const device = (await query('SELECT * FROM devices WHERE device_id = $1', [deviceId])).rows[0];
      return res.json({ device: formatDevice(device), registered: false });
    }

    const insert = await query(
      `INSERT INTO devices (device_id, shop_name, hostname, platform, app_version, fingerprint_meta, status)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'pending') RETURNING *`,
      [
        deviceId,
        shopName || 'Unassigned Shop',
        hostname || null,
        platform || null,
        appVersion || null,
        JSON.stringify(fingerprintMeta || {}),
      ]
    );

    res.status(201).json({ device: formatDevice(insert.rows[0]), registered: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
});

/** POS can check if device has active license on server (optional online check) */
router.get('/devices/:deviceId/status', requirePosKey, async (req, res) => {
  try {
    const { deviceId } = req.params;
    const device = await query('SELECT * FROM devices WHERE device_id = $1', [deviceId]);
    if (!device.rows.length) {
      return res.status(404).json({ error: 'Device not registered' });
    }

    const license = await query(
      `SELECT * FROM licenses WHERE device_id = $1 AND revoked_at IS NULL
       ORDER BY expires_at DESC LIMIT 1`,
      [deviceId]
    );

    const row = license.rows[0];
    res.json({
      device: formatDevice(device.rows[0]),
      hasLicense: Boolean(row),
      expiresAt: row?.expires_at || null,
      revoked: Boolean(row?.revoked_at),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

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

export default router;
