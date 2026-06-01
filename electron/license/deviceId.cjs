const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');

function deviceIdPath(userDataDir) {
  return path.join(userDataDir, 'device-id.json');
}

function getOrCreateDeviceId(userDataDir) {
  const file = deviceIdPath(userDataDir);
  if (fs.existsSync(file)) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (data.deviceId) return data;
    } catch {
      /* regenerate */
    }
  }

  const machine = [os.hostname(), os.platform(), os.arch(), os.cpus()[0]?.model || 'cpu'].join('|');
  const secret = crypto.randomBytes(16).toString('hex');
  const hash = crypto.createHash('sha256').update(`${machine}:${secret}`).digest('hex');
  const deviceId = `payilo-${hash.slice(0, 40)}`;

  const payload = {
    deviceId,
    createdAt: new Date().toISOString(),
    fingerprintMeta: {
      hostname: os.hostname(),
      platform: process.platform,
      arch: os.arch(),
    },
  };

  fs.writeFileSync(file, JSON.stringify(payload, null, 2), 'utf8');
  return payload;
}

module.exports = { getOrCreateDeviceId };
