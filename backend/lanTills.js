/**
 * Shop till seats vs license maxDevices (PCs allowed on this shop).
 * Extra LAN tills send X-Pos-Device-Id (+ HMAC proof when packaged);
 * the main PC is seeded via POS_DEVICE_ID.
 */
import fs from 'fs';
import path from 'path';
import { isLanListenEnabled, isLoopbackRequest } from './lanAccess.js';
import { tillProofRequired, verifyTillProofHeaders } from './tillProof.js';

const FILE = 'lan-tills.json';
const HEADER = 'x-pos-device-id';

function tillsPath(dataDir) {
  return path.join(dataDir, FILE);
}

function readTills(dataDir) {
  const file = tillsPath(dataDir);
  if (!fs.existsSync(file)) return { tills: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const tills = Array.isArray(raw?.tills) ? raw.tills : [];
    return { tills };
  } catch {
    return { tills: [] };
  }
}

function writeTills(dataDir, tills) {
  fs.writeFileSync(tillsPath(dataDir), `${JSON.stringify({ tills }, null, 2)}\n`, 'utf8');
}

/** Exclusive create lock so concurrent till registration cannot bypass maxTills. */
function withTillsLock(dataDir, fn) {
  const lockPath = path.join(dataDir, 'lan-tills.lock');
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    try {
      const fd = fs.openSync(lockPath, 'wx');
      try {
        return fn();
      } finally {
        try {
          fs.closeSync(fd);
        } catch {
          // ignore
        }
        try {
          fs.unlinkSync(lockPath);
        } catch {
          // ignore
        }
      }
    } catch (err) {
      if (err?.code !== 'EEXIST') throw err;
      const waitUntil = Date.now() + 25;
      while (Date.now() < waitUntil) {
        /* spin */
      }
    }
  }
  // Fail closed — concurrent till registration must not race without a lock.
  throw new Error('Till registry is busy — try again');
}

function normalizeDeviceId(raw) {
  const id = String(raw || '').trim();
  if (!id || id.length > 120) return '';
  if (!/^[\w.:-]+$/.test(id)) return '';
  return id;
}

/** License max PCs; default 1 (single-PC shop). */
export function maxTillsFromGate(gate) {
  const n = Number(gate?.maxTills ?? gate?.maxDevices);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(50, Math.floor(n));
}

export function seedMainTill(dataDir, deviceId, meta = {}) {
  const id = normalizeDeviceId(deviceId);
  if (!id) return;
  touchTill(
    dataDir,
    id,
    {
      hostname: meta.hostname || 'main-pc',
      role: 'server',
      fingerprintHash: meta.fingerprintHash || '',
    },
    50
  );
}

function touchTill(dataDir, deviceId, meta, maxTills) {
  return withTillsLock(dataDir, () => {
    const now = new Date().toISOString();
    const fresh = readTills(dataDir).tills;
    const idx = fresh.findIndex((t) => t.deviceId === deviceId);
    const incomingFp = String(meta.fingerprintHash || '')
      .trim()
      .toLowerCase();
    if (idx >= 0) {
      const bound = String(fresh[idx].fingerprintHash || '')
        .trim()
        .toLowerCase();
      // Same deviceId with a different machine fingerprint = spoof / cloned id file.
      if (bound && incomingFp && bound !== incomingFp) {
        return {
          ok: false,
          error: 'This till identity does not match the registered PC. Reinstall or contact support.',
          code: 'TILL_IDENTITY',
        };
      }
      fresh[idx] = {
        ...fresh[idx],
        lastSeenAt: now,
        hostname: meta.hostname || fresh[idx].hostname,
        ...(bound ? {} : incomingFp ? { fingerprintHash: incomingFp } : {}),
      };
      writeTills(dataDir, fresh);
      return { ok: true, tills: fresh };
    }
    if (fresh.length >= maxTills) {
      return {
        ok: false,
        error: `This license allows ${maxTills} PC(s). Contact your provider to add another till.`,
        code: 'TILL_LIMIT',
        used: fresh.length,
        maxTills,
      };
    }
    fresh.push({
      deviceId,
      hostname: meta.hostname || '',
      role: meta.role || 'till',
      fingerprintHash: incomingFp || undefined,
      firstSeenAt: now,
      lastSeenAt: now,
    });
    writeTills(dataDir, fresh);
    return { ok: true, tills: fresh };
  });
}

/**
 * When LAN sharing is on, non-loopback API calls must present a device id
 * and fit under license maxDevices / maxTills.
 */
export function createTillLimitMiddleware(dataDir, getMaxTills) {
  return function requireTillSeat(req, res, next) {
    if (process.env.IS_DESKTOP !== '1') return next();
    if (!isLanListenEnabled()) return next();
    if (
      process.env.LICENSE_SKIP === '1' &&
      process.env.ELECTRON_IS_PACKAGED === '0'
    ) {
      return next();
    }
    if (isLoopbackRequest(req)) return next();

    const pathname = req.path || req.url?.split('?')[0] || '';
    if (pathname === '/health' || pathname === '/app/info') return next();
    if (
      pathname === '/system/backup-sqlite' ||
      pathname === '/system/backup-postgres'
    ) {
      return next();
    }

    const deviceId = normalizeDeviceId(req.headers[HEADER] || req.headers['X-Pos-Device-Id']);
    if (!deviceId) {
      return res.status(403).json({
        error: 'This till is not identified. Restart the app on this PC.',
        code: 'TILL_REQUIRED',
      });
    }

    let fingerprintHash = '';
    if (tillProofRequired()) {
      const proof = verifyTillProofHeaders(req.headers, deviceId);
      if (!proof.ok) {
        return res.status(403).json({
          error: 'This till failed identity check. Restart the app on this PC.',
          code: 'TILL_PROOF',
          reason: proof.reason,
        });
      }
      fingerprintHash = proof.fingerprintHash;
    } else {
      // Dev / unpackaged: accept optional proof when present; still bind fp if sent.
      const optional = verifyTillProofHeaders(req.headers, deviceId);
      if (optional.ok) {
        fingerprintHash = optional.fingerprintHash;
      } else {
        fingerprintHash = String(req.headers['x-pos-device-fp'] || '')
          .trim()
          .toLowerCase();
      }
    }

    const maxTills = getMaxTills();
    let result;
    try {
      result = touchTill(
        dataDir,
        deviceId,
        {
          hostname: String(req.headers['x-pos-device-label'] || '').slice(0, 80),
          role: 'till',
          fingerprintHash,
        },
        maxTills
      );
    } catch {
      return res.status(503).json({
        error: 'Till registry is busy — try again',
        code: 'TILL_BUSY',
      });
    }
    if (!result.ok) {
      return res.status(403).json({
        error: result.error,
        code: result.code,
        used: result.used,
        maxTills: result.maxTills,
      });
    }
    return next();
  };
}
