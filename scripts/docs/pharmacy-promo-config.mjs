/**
 * Pharmacy promo video — which scenes to include.
 *
 * Edit this file OR pass CLI flags:
 *   npm run docs:video -- --skip=customers,suppliers
 *   npm run docs:video -- --only=intro,products,pos-sale,stock-report,about
 *   npm run docs:video -- --list
 */
export const PHARMACY_VIDEO_SCENES = [
  { id: 'intro', label: 'Login / intro', default: true },
  { id: 'products', label: 'Products (medicine master)', default: true },
  { id: 'pos', label: 'POS overview', default: true },
  { id: 'pos-sale', label: 'POS — search & add item', default: true },
  { id: 'pos-save', label: 'POS — save bill (F9)', default: true },
  { id: 'sales', label: 'Sales history', default: true },
  { id: 'purchases', label: 'Purchases', default: true },
  { id: 'customers', label: 'Customers', default: true },
  { id: 'suppliers', label: 'Suppliers', default: true },
  { id: 'stock-report', label: 'Stock report', default: true },
  { id: 'sales-report', label: 'Sales report', default: true },
  { id: 'invoice-setup', label: 'Invoice setup', default: true },
  { id: 'settings', label: 'Settings', default: true },
  { id: 'expenses', label: 'Expenses', default: true },
  { id: 'about', label: 'About / outro', default: true },
];

/** Default enabled scene ids (copy to pharmacy-video.config.json to customize). */
export function defaultEnabledSceneIds() {
  return PHARMACY_VIDEO_SCENES.filter((s) => s.default).map((s) => s.id);
}

export function listScenesHelp() {
  console.log('\nAvailable scenes (use id with --skip or --only):\n');
  for (const s of PHARMACY_VIDEO_SCENES) {
    console.log(`  ${s.id.padEnd(16)} ${s.label}${s.default ? '' : ' (off by default)'}`);
  }
  console.log('\nExamples:');
  console.log('  npm run docs:video -- --skip=customers,suppliers,expenses');
  console.log('  npm run docs:video -- --only=intro,products,pos-sale,stock-report,about');
  console.log('  npm run docs:video -- --config=docs/customer/marketing/pharmacy-video.config.json\n');
}
