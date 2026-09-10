/**
 * Payilo Retail promo video — narration + UI actions per scene.
 */
import {
  addPosDemoItem,
  confirmBillPin,
  idleOnPage,
  loginDemoUser,
  openLogin,
  openPos,
  pressKeyWithCursor,
  routeScene,
} from './promo-scenario-utils.mjs';
import { pickNarration } from './promo-narration.mjs';

const POS_DEMO_SEARCH = 'Rice';

const T_EN = {
  intro:
    'Payilo Retail — offline desktop billing for shops. Sign in with email and password, then the counter is ready for fast sales, stock, and reports.',
  products: 'Add the item catalog in Products — name, barcode, and price. Bring stock in with Purchases.',
  pos: 'Open POS at the counter. Search by name or scan a barcode.',
  'pos-sale':
    'Search for an item — for example Basmati Rice — and press Enter. It is added to the bill.',
  'pos-save':
    'Select cash payment and press F9 to save. Confirm with the cashier PIN, then your receipt can print immediately.',
  sales: 'Use Sales to find past bills and reprint receipts anytime.',
  purchases: 'Record stock-in from suppliers — inventory updates automatically. Mark FOC for free bonus lines.',
  customers: 'Manage customer accounts and credit balances under Customers.',
  suppliers: 'Track distributors and payables under Suppliers.',
  'stock-report': 'Stock Report shows quantities and low-stock items.',
  'sales-report': 'Sales Report gives day-wise totals, top items, and a bill list.',
  'invoice-setup':
    'Invoice Setup controls shop name, logo, footer, thermal receipts, and A4 invoices.',
  settings: 'Settings turns modules on or off and manages tax and license check-in.',
  expenses: 'Record rent, salary, and running costs in Expenses.',
  about: 'Payilo Retail — install once, bill every day. Visit payilo dot vercel dot app.',
};

const T_UR_ROMAN = {
  intro:
    'Payilo Retail — har shop ke liye offline desktop billing. Email aur password se sign in karein, phir tez counter, stock aur reports ek hi system mein.',
  products: 'Products mein item catalog add karein — naam, barcode, rate. Stock Purchases se laayein.',
  pos: 'Counter par POS kholen. Naam se search karein ya barcode scan karein.',
  'pos-sale':
    'Item search karein — jaise Basmati Rice — aur Enter dabayein. Item bill mein add ho jata hai.',
  'pos-save':
    'Cash par F9 se bill save karein, cashier PIN se confirm karein. Receipt turant print ho sakti hai.',
  sales: 'Sales screen par purani bills dhundhein aur dubara print karein.',
  purchases: 'Purchases se supplier se aaya maal record karein — stock automatic barhta hai. FOC se free bonus line mark karein.',
  customers: 'Customers par udhaar accounts aur balance manage karein.',
  suppliers: 'Suppliers list mein distributors aur payables track karein.',
  'stock-report': 'Stock Report par quantity aur low-stock items dekhein.',
  'sales-report': 'Sales Report se din, top items aur bill list dekh sakte hain.',
  'invoice-setup':
    'Invoice Setup par shop name, logo, footer, thermal receipt aur A4 invoice set karein.',
  settings: 'Settings se modules, tax aur license check-in manage karein.',
  expenses: 'Expenses mein rent, salary aur shop ke kharch record karein.',
  about:
    'Payilo Retail — ek dafa install, rozana billing. Website: payilo dot vercel dot app.',
};

const T_UR_SCRIPT = {
  intro:
    'پےیلو ریٹیل — ہر دکان کے لیے آف لائن ڈیسک ٹاپ بلنگ۔ ای میل اور پاس ورڈ سے سائن ان کریں، پھر تیز کاؤنٹر، اسٹاک اور رپورٹس ایک ہی سسٹم میں۔',
  products: 'پروڈکٹس میں آئٹم کیٹلاگ شامل کریں — نام، بارکوڈ، rate۔ اسٹاک پرچیزز سے لائیں۔',
  pos: 'کاؤنٹر پر POS کھولیں۔ نام سے تلاش کریں یا بارکوڈ اسکین کریں۔',
  'pos-sale':
    'آئٹم تلاش کریں — جیسے Basmati Rice — اور Enter دبائیں۔ آئٹم بل میں شامل ہو جاتا ہے۔',
  'pos-save':
    'کیش پر F9 سے بل محفوظ کریں، کیشیر PIN سے تصدیق کریں۔ رسید فوراً پرنٹ ہو سکتی ہے۔',
  sales: 'سیلز اسکرین سے پرانے بل تلاش کریں اور دوبارہ پرنٹ کریں۔',
  purchases: 'پرچیزز میں سپلائر سے آیا مال ریکارڈ کریں — اسٹاک خود بخود بڑھتا ہے۔ FOC سے مفت بونس لائن۔',
  customers: 'کسٹمرز میں ادھار اکاؤنٹس اور بیلنس منظم کریں۔',
  suppliers: 'سپلائرز لسٹ میں ڈسٹریبیوٹرز اور واجبات ٹریک کریں۔',
  'stock-report': 'اسٹاک رپورٹ میں مقدار اور کم اسٹاک والے آئٹمز دیکھیں۔',
  'sales-report': 'سیلز رپورٹ سے روزانہ کل، ٹاپ آئٹمز اور بل کی فہرست دیکھیں۔',
  'invoice-setup':
    'انوائس سیٹ اپ میں دکان کا نام، لوگو، فوٹر، تھرمل رسید اور A4 انوائس مقرر کریں۔',
  settings: 'سیٹنگز سے ماڈیولز، ٹیکس اور لائسنس چیک اِن منظم کریں۔',
  expenses: 'اخراجات میں rent، salary اور دکان کے خرچ ریکارڈ کریں۔',
  about:
    'پےیلو ریٹیل — ایک بار انسٹال، روزانہ بلنگ۔ ویب سائٹ: payilo dot vercel dot app.',
};

export function getRetailPromoSteps(lang = 'en') {
  const t = pickNarration(lang, T_EN, T_UR_SCRIPT, T_UR_ROMAN);

  return [
    {
      id: 'intro',
      text: t.intro,
      async prepare(page, ctx) {
        await openLogin(page, ctx);
      },
      async run(page, ctx) {
        await loginDemoUser(page, ctx);
      },
    },
    routeScene('products', t.products, '/products'),
    {
      id: 'pos',
      text: t.pos,
      async prepare(page, ctx) {
        await openPos(page, ctx);
        ctx._posCartReady = false;
      },
      async run(page, ctx) {
        await idleOnPage(page, ctx);
      },
    },
    {
      id: 'pos-sale',
      text: t['pos-sale'],
      async prepare(page, ctx) {
        await openPos(page, ctx);
      },
      async run(page, ctx) {
        await addPosDemoItem(page, ctx, POS_DEMO_SEARCH);
      },
    },
    {
      id: 'pos-save',
      text: t['pos-save'],
      async prepare(page, ctx) {
        await openPos(page, ctx);
        if (!ctx._posCartReady) {
          await addPosDemoItem(page, ctx, POS_DEMO_SEARCH);
        }
      },
      async run(page, ctx) {
        await pressKeyWithCursor(page, ctx, 'F9');
        await confirmBillPin(page, ctx);
      },
    },
    routeScene('sales', t.sales, '/sales'),
    routeScene('purchases', t.purchases, '/purchases'),
    routeScene('customers', t.customers, '/customers'),
    routeScene('suppliers', t.suppliers, '/suppliers'),
    routeScene('stock-report', t['stock-report'], '/stock-report', 550),
    routeScene('sales-report', t['sales-report'], '/sales-report'),
    routeScene('invoice-setup', t['invoice-setup'], '/templates'),
    routeScene('settings', t.settings, '/settings'),
    routeScene('expenses', t.expenses, '/expenses'),
    routeScene('about', t.about, '/about', 400),
  ];
}
