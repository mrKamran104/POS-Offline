import type { EditionModuleDef } from '../types';

/** Pharmacy pack — batch, expiry, loose stock; cart/report UI variants live here over time. */
export const pharmacyModule: EditionModuleDef = {
  id: 'pharmacy',
  label: 'Pharmacy',
  features: ['batch_expiry', 'loose_stock'],
  reports: ['expiry_loss', 'near_expiry'],
};
