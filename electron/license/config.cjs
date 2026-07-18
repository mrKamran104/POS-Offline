require('../loadEnv.cjs').loadLicenseEnv();

module.exports = {
  get licenseServerUrl() {
    return process.env.LICENSE_SERVER_URL || 'https://pos-offline.onrender.com';
  },
  get registrationKey() {
    return process.env.POS_REGISTRATION_KEY || '';
  },
  get skipLicenseCheck() {
    return process.env.LICENSE_SKIP === '1';
  },
  get appPepper() {
    return process.env.LICENSE_APP_PEPPER || 'payilo-pos-v2';
  },
};
