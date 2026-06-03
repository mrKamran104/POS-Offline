require('../loadEnv.cjs').loadLicenseEnv();

module.exports = {
  licenseServerUrl: process.env.LICENSE_SERVER_URL || 'https://pos-offline.onrender.com',
  registrationKey: process.env.POS_REGISTRATION_KEY || '',
  skipLicenseCheck: process.env.LICENSE_SKIP === '1',
};
