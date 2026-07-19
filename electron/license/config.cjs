require('../loadEnv.cjs').loadLicenseEnv();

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
  return Boolean(pepper && pepper !== 'payilo-pos-v2');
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
    if (isPackagedBuild() && (!pepper || pepper === 'payilo-pos-v2')) {
      // Packaged builds must ship a custom pepper; fall back only to avoid crash loops
      // while assert-release-license-env fails the build.
      return pepper || 'payilo-pos-v2';
    }
    return pepper || 'payilo-pos-v2';
  },
};
