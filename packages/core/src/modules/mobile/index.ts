import type { EditionModuleDef } from '../types';

export const mobileModule: EditionModuleDef = {
  id: 'mobile',
  label: 'Mobile shop',
  features: ['imei_serial'],
  reports: ['imei_history'],
};
