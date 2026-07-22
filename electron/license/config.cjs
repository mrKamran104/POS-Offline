require('../loadEnv.cjs').loadLicenseEnv();
const { defaultAppPepper } = require('./devDefaults.cjs');

/** Set by main.cjs after Electron app is ready. Packaged builds never honor LICENSE_SKIP. */
let packaged = null;

function setPackaged(value) {
  packaged = Boolean(value);
  if (packaged) {
    delete process.env.LICENSE_SKIP;
  }
}

function isPackagedBuild() {
  if (packaged !== null) return packaged;
  return process.env.ELECTRON_IS_PACKAGED === '1';
}

function hasCustomPepper() {
  const pepper = process.env.LICENSE_APP_PEPPER;
  const fallback = defaultAppPepper();
  return Boolean(pepper && pepper !== fallback);
}

module.exports = {
  setPackaged,
  isPackagedBuild,
  hasCustomPepper,
  get licenseServerUrl() {
    return process.env.LICENSE_SERVER_URL || 'https://pos-offline.onrender.com';
  },
  get registrationKey() {
    return process.env.POS_REGISTRATION_KEY || '';
  },
  get skipLicenseCheck() {
    if (isPackagedBuild()) return false;
    return process.env.LICENSE_SKIP === '1';
  },
  get appPepper() {
    const pepper = process.env.LICENSE_APP_PEPPER;
    const fallback = defaultAppPepper();
    if (isPackagedBuild() && (!pepper || pepper === fallback)) {
      // Packaged builds must ship a custom pepper; fall back only to avoid crash loops
      // while assert-release-license-env fails the build.
      return pepper || fallback;
    }
    return pepper || fallback;
  },
};
