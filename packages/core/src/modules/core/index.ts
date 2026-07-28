import type { EditionModuleDef } from '../types';

/** Shared by every edition: sales, stock, purchases, day-close, etc. */
export const coreModule: EditionModuleDef = {
  id: 'core',
  label: 'Core',
  features: ['core'],
  reports: ['sales', 'stock', 'purchase', 'profit_loss', 'day_close'],
};
