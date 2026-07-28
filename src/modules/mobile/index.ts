import type { EditionModuleDef } from '../types';

/** Stub — IMEI / serial pack (not buildable yet). */
export const mobileModule: EditionModuleDef = {
  id: 'mobile',
  label: 'Mobile shop',
  features: ['imei_serial'],
  reports: ['imei_history'],
};
