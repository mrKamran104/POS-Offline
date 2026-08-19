const fs = require('fs');
const os = require('os');
const path = require('path');

const FILE = 'lan-config.json';

function defaultConfig() {
  return {
    role: 'server',
    lanShare: false,
    port: 3001,
    serverUrl: '',
  };
}

function configPath(userDataDir) {
  return path.join(userDataDir, FILE);
}

function listLanIPv4() {
  const out = [];
  const ifaces = os.networkInterfaces();
  for (const name of Object.keys(ifaces || {})) {
    for (const net of ifaces[name] || []) {
      if (net.internal || net.family !== 'IPv4') continue;
      const a = net.address || '';
      if (a.startsWith('10.') || a.startsWith('192.168.') || /^172\.(1[6-9]|2\d|3[0-1])\./.test(a)) {
        out.push(a);
      }
    }
  }
  return [...new Set(out)];
}

function normalizePort(raw, fallback = 3001) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 65535) return fallback;
  return n;
}

function normalizeServerUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return { error: 'Enter the main PC address, e.g. http://192.168.1.10:3001' };
  if (!/^https?:\/\//i.test(s)) s = `http://${s}`;
  let u;
  try {
    u = new URL(s);
  } catch {
    return { error: 'Invalid address' };
  }
  if (u.protocol !== 'http:') return { error: 'Use http:// on the shop LAN (not https)' };
  if (u.username || u.password) return { error: 'Address must not include a user name' };
  const host = u.hostname;
  if (!host || host === '0.0.0.0') return { error: 'Enter the main PC LAN IP or computer name' };
  const port = u.port ? Number(u.port) : 3001;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { error: 'Invalid port' };
  }
  u.port = String(port);
  u.pathname = '';
  u.search = '';
  u.hash = '';
  return { url: u.toString().replace(/\/$/, '') };
}

function readLanConfig(userDataDir) {
  const base = defaultConfig();
  const file = configPath(userDataDir);
  if (!fs.existsSync(file)) return { ...base, ipv4: listLanIPv4() };
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const role = raw.role === 'client' ? 'client' : 'server';
    const port = normalizePort(raw.port, base.port);
    const serverUrl = typeof raw.serverUrl === 'string' ? raw.serverUrl.trim() : '';
    return {
      role,
      lanShare: raw.lanShare === true,
      port,
      serverUrl,
      ipv4: listLanIPv4(),
    };
  } catch {
    return { ...base, ipv4: listLanIPv4() };
  }
}

function writeLanConfig(userDataDir, patch) {
  const current = readLanConfig(userDataDir);
  const next = {
    role: patch.role === 'client' ? 'client' : 'server',
    lanShare: patch.lanShare === true,
    port: normalizePort(patch.port, current.port),
    serverUrl: typeof patch.serverUrl === 'string' ? patch.serverUrl.trim() : current.serverUrl,
  };
  if (next.role === 'client') {
    const checked = normalizeServerUrl(next.serverUrl);
    if (checked.error) return { ok: false, error: checked.error };
    next.serverUrl = checked.url;
    next.lanShare = false;
  } else {
    next.serverUrl = '';
  }
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(configPath(userDataDir), `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return { ok: true, config: { ...next, ipv4: listLanIPv4() } };
}

module.exports = {
  readLanConfig,
  writeLanConfig,
  listLanIPv4,
  normalizeServerUrl,
  normalizePort,
};
