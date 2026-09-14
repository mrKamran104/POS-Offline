/**
 * Payilo Retail promo video — scene catalog (ids for --list / --only / --skip).
 * Which scenes run = only what you put in the preset config (or --only=...).
 *
 * Presets: --preset=short|long|howto
 *   npm run docs:video:retail:short | :long | :howto
 */
export const RETAIL_VIDEO_SCENES = [
  { id: 'intro', label: 'Login / intro' },
  { id: 'products', label: 'Products (catalog overview)' },
  { id: 'products-add', label: 'Products — add item (how-to)' },
  { id: 'purchases', label: 'Purchases overview' },
  { id: 'purchases-add', label: 'Purchases — new stock-in line (how-to)' },
  { id: 'stock-adjust', label: 'Stock Adjust — opening / fix (how-to)' },
  { id: 'pos', label: 'POS overview' },
  { id: 'pos-sale', label: 'POS — search & add item' },
  { id: 'pos-save', label: 'POS — save bill (F9)' },
  { id: 'sales', label: 'Sales history overview' },
  { id: 'sales-open', label: 'Sales — open bill detail' },
  { id: 'sales-reprint', label: 'Sales — receipt reprint preview' },
  { id: 'customers', label: 'Customers & credit' },
  { id: 'suppliers', label: 'Suppliers' },
  { id: 'stock-report', label: 'Stock report overview' },
  { id: 'stock-report-filter', label: 'Stock report — filters' },
  { id: 'sales-report', label: 'Sales report overview' },
  { id: 'sales-report-filter', label: 'Sales report — period & types' },
  { id: 'invoice-setup', label: 'Invoice setup (optional)' },
  { id: 'settings', label: 'Settings' },
  { id: 'expenses', label: 'Expenses' },
  { id: 'about', label: 'About / outro' },
];

export function listScenesHelp() {
  console.log('\nPayilo Retail — available scenes:\n');
  for (const s of RETAIL_VIDEO_SCENES) {
    console.log(`  ${s.id.padEnd(22)} ${s.label}`);
  }
  console.log('\nAlways pick a preset: npm run docs:video:retail:short | :long | :howto');
  console.log('\nExamples:');
  console.log('  npm run docs:video:retail:long -- --skip=customers,suppliers,expenses');
  console.log('  npm run docs:video:retail:short -- --lang=ur');
  console.log('  npm run docs:video:retail:howto -- --only=intro,products-add,pos-sale,about\n');
}
