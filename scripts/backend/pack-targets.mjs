/**
 * Resolve which Prisma query-engine binaryTargets to keep in backend-dist.
 *
 * Env: POS_PACK_TARGETS=windows|darwin|darwin-arm64|debian-openssl-3.0.x|all|current
 * Also accepts win, mac, mac-x64, mac-arm64, linux.
 */
export const ENGINE_BY_TARGET = {
  windows: ['query_engine-windows.dll.node'],
  darwin: ['libquery_engine-darwin.dylib.node'],
  'darwin-arm64': ['libquery_engine-darwin-arm64.dylib.node'],
  'debian-openssl-3.0.x': ['libquery_engine-debian-openssl-3.0.x.so.node'],
};

export function defaultPackTargets() {
  if (process.platform === 'win32') return ['windows'];
  if (process.platform === 'darwin') {
    return [process.arch === 'arm64' ? 'darwin-arm64' : 'darwin'];
  }
  return ['debian-openssl-3.0.x'];
}

export function resolvePackTargets(raw = process.env.POS_PACK_TARGETS) {
  const value = String(raw || '').trim().toLowerCase();
  if (!value || value === 'current' || value === 'host') return defaultPackTargets();
  if (value === 'all') {
    return ['windows', 'darwin', 'darwin-arm64', 'debian-openssl-3.0.x'];
  }
  const parts = value
    .split(/[,\s]+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      if (p === 'win' || p === 'win32') return 'windows';
      if (p === 'mac' || p === 'macos') return process.arch === 'arm64' ? 'darwin-arm64' : 'darwin';
      if (p === 'mac-x64' || p === 'darwin-x64') return 'darwin';
      if (p === 'mac-arm64') return 'darwin-arm64';
      if (p === 'linux') return 'debian-openssl-3.0.x';
      return p;
    });
  const unknown = parts.filter((p) => !ENGINE_BY_TARGET[p]);
  if (unknown.length) {
    throw new Error(
      `Unknown POS_PACK_TARGETS: ${unknown.join(', ')}. ` +
        `Use: windows, darwin, darwin-arm64, debian-openssl-3.0.x (or all)`
    );
  }
  return [...new Set(parts)];
}

/** Infer pack targets from electron-builder CLI flags (+ host default). */
export function packTargetsFromElectronBuilderArgs(argv = process.argv.slice(2)) {
  const flags = new Set(argv.filter((a) => a.startsWith('--')));
  const targets = new Set();
  const wantWin = flags.has('--win') || flags.has('--windows');
  const wantMac = flags.has('--mac') || flags.has('--macos');
  const wantLinux = flags.has('--linux');
  const wantX64 = flags.has('--x64');
  const wantArm64 = flags.has('--arm64');

  if (wantWin) targets.add('windows');
  if (wantLinux) targets.add('debian-openssl-3.0.x');
  if (wantMac) {
    if (wantArm64) targets.add('darwin-arm64');
    if (wantX64) targets.add('darwin');
    if (!wantArm64 && !wantX64) {
      targets.add(process.arch === 'arm64' ? 'darwin-arm64' : 'darwin');
    }
  }

  // Arch-only flags without OS → apply to host OS
  if (!wantWin && !wantMac && !wantLinux && (wantX64 || wantArm64)) {
    if (process.platform === 'darwin') {
      if (wantArm64) targets.add('darwin-arm64');
      if (wantX64) targets.add('darwin');
    } else if (process.platform === 'win32') {
      targets.add('windows');
    } else {
      targets.add('debian-openssl-3.0.x');
    }
  }

  if (targets.size === 0) return defaultPackTargets();
  return [...targets];
}
