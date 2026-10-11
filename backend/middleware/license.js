import { getEditionProductName } from '../shopType.js';
import { isLoopbackRequest } from '../lanAccess.js';
import { readGateFile, verifyGateEnvelope } from '../licenseGate.js';

/**
 * Paths that stay open so Electron can boot and show the license screen.
 * Relative to the `/api` mount (Express strips the mount prefix from req.path).
 */
const OPEN_PATHS = new Set(['/health', '/app/info']);

/**
 * Desktop-only license gate. Web/dev backend (IS_DESKTOP !== '1') is unchanged.
 */
export function createLicenseMiddleware(dataDir) {
  return function requireDesktopLicense(req, res, next) {
    if (process.env.IS_DESKTOP !== '1') {
      return next();
    }

    const pathname = req.path || req.url?.split('?')[0] || '';
    if (OPEN_PATHS.has(pathname)) {
      return next();
    }
    // Main-PC Electron backup posts to loopback only — never from another till.
    if (
      (pathname === '/system/backup-sqlite' || pathname === '/system/backup-postgres') &&
      isLoopbackRequest(req)
    ) {
      return next();
    }

    // Skip only for unpackaged Electron (`electron:dev`). Stolen backend-dist
    // without ELECTRON_IS_PACKAGED=0 must not honor LICENSE_SKIP.
    if (process.env.ELECTRON_IS_PACKAGED === '1') {
      // fall through to gate check
    } else if (
      process.env.LICENSE_SKIP === '1' &&
      process.env.ELECTRON_IS_PACKAGED === '0'
    ) {
      return next();
    }

    const gate = readGateFile(dataDir);
    const check = verifyGateEnvelope(gate);
    if (check.ok) {
      return next();
    }

    const reasonMessages = {
      expired: 'License validation period ended. Connect to the internet to validate.',
      pepper_insecure: 'This build is missing a secure license key. Reinstall from your provider.',
      device_mismatch: 'License gate does not match this PC. Activate the license on this computer.',
      missing_device: 'License gate is incomplete. Validate your license again.',
    };

    return res.status(402).json({
      error: 'License required',
      code: 'LICENSE_REQUIRED',
      reason: check.reason,
      message:
        reasonMessages[check.reason] ||
        `Activate or validate your license to use ${getEditionProductName()}.`,
    });
  };
}

export { readGateFile, verifyGateEnvelope };
