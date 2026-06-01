const fs = require('fs');
const path = require('path');

function licensePath(userDataDir) {
  return path.join(userDataDir, 'license.json');
}

function loadLicense(userDataDir) {
  const file = licensePath(userDataDir);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function saveLicense(userDataDir, data) {
  const file = licensePath(userDataDir);
  fs.writeFileSync(
    file,
    JSON.stringify({ ...data, updatedAt: new Date().toISOString() }, null, 2),
    'utf8'
  );
}

function clearLicense(userDataDir) {
  const file = licensePath(userDataDir);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

module.exports = { loadLicense, saveLicense, clearLicense };
