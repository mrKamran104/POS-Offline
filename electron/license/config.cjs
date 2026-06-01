module.exports = {
  licenseServerUrl: process.env.LICENSE_SERVER_URL || 'http://localhost:4000',
  registrationKey: process.env.POS_REGISTRATION_KEY || 'dev-pos-registration-key',
  skipLicenseCheck: process.env.LICENSE_SKIP === '1',
};
