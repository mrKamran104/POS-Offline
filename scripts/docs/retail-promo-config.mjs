/**
 * Payilo Retail promo video — which scenes to include.
 */
export const RETAIL_VIDEO_SCENES = [
  { id: 'intro', label: 'Login / intro', default: true },
  { id: 'products', label: 'Products (item master)', default: true },
  { id: 'pos', label: 'POS overview', default: true },
  { id: 'pos-sale', label: 'POS — search & add item', default: true },
  { id: 'pos-save', label: 'POS — save bill (F9)', default: true },
  { id: 'sales', label: 'Sales history', default: true },
  { id: 'purchases', label: 'Purchases', default: true },
  { id: 'customers', label: 'Customers & credit', default: true },
  { id: 'suppliers', label: 'Suppliers', default: true },
  { id: 'stock-report', label: 'Stock report', default: true },
  { id: 'sales-report', label: 'Sales report', default: true },
  { id: 'invoice-setup', label: 'Invoice setup', default: true },
  { id: 'settings', label: 'Settings', default: true },
  { id: 'expenses', label: 'Expenses', default: true },
  { id: 'about', label: 'About / outro', default: true },
];

export function defaultEnabledSceneIds() {
  return RETAIL_VIDEO_SCENES.filter((s) => s.default).map((s) => s.id);
}

export function listScenesHelp() {
  console.log('\nPayilo Retail — available scenes:\n');
  for (const s of RETAIL_VIDEO_SCENES) {
    console.log(`  ${s.id.padEnd(16)} ${s.label}`);
  }
  console.log('\nExamples:');
  console.log('  npm run docs:video:retail -- --skip=customers,suppliers');
  console.log('  npm run docs:video:retail -- --only=intro,products,pos-sale,about');
  console.log('  npm run docs:video:retail -- --config=docs/customer/marketing/retail-video.config.json\n');
}
