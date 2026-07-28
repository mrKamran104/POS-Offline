import type { EditionModuleDef } from '../types';

/** Stub — tables / kitchen / delivery (not buildable yet). */
export const cafeModule: EditionModuleDef = {
  id: 'cafe',
  label: 'Cafe',
  features: ['tables', 'kitchen', 'delivery'],
  reports: ['table_turnover', 'delivery'],
};
