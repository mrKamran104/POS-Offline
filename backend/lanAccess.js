/**
 * LAN multi-till helpers: private-network CORS and loopback detection.
 * SQLite stays on the server process only — clients use HTTP.
 */

export function isLoopbackHttpOrigin(origin) {
  try {
    const u = new URL(origin);
    return (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

export function isLoopbackAddress(addr) {
  const a = String(addr || '').replace('::ffff:', '');
  return a === '127.0.0.1' || a === '::1' || a === 'localhost';
}

export function isLoopbackRequest(req) {
  return isLoopbackAddress(req.socket?.remoteAddress);
}

/** True when this process should accept LAN tills (server PC). */
export function isLanListenEnabled() {
  return String(process.env.POS_LAN_LISTEN || '').trim() === '1';
}

function ipv4Parts(hostname) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(hostname || ''));
  if (!m) return null;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  if (parts.some((n) => n > 255)) return null;
  return parts;
}

export function isPrivateLanIPv4(hostname) {
  const p = ipv4Parts(hostname);
  if (!p) return false;
  const [a, b] = p;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/** Browser Origin from another till on the shop LAN (http only). */
export function isPrivateLanHttpOrigin(origin) {
  try {
    const u = new URL(origin);
    if (u.protocol !== 'http:') return false;
    if (u.username || u.password) return false;
    const h = u.hostname;
    if (h === 'localhost' || h === '127.0.0.1') return true;
    return isPrivateLanIPv4(h);
  } catch {
    return false;
  }
}

export function resolveListenHost({ isDesktopProcess, lanListen } = {}) {
  const lan = lanListen ?? isLanListenEnabled();
  if (lan) return '0.0.0.0';
  const envHost = String(process.env.HOST || '127.0.0.1').trim() || '127.0.0.1';
  if (isDesktopProcess && envHost !== '127.0.0.1' && envHost !== 'localhost') {
    return '127.0.0.1';
  }
  return envHost;
}
