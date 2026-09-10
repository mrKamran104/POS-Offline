/**
 * Payilo Pharmacy promo video — narration + UI actions per scene.
 * Scene list / enable-disable: scripts/docs/pharmacy-promo-config.mjs
 * Voices: scripts/docs/promo-voices.mjs
 */
import {
  addPosDemoItem,
  clickRowWithText,
  confirmBillPin,
  go,
  idleOnPage,
  loginDemoUser,
  openLogin,
  openPos,
  pressKeyWithCursor,
  routeScene,
  switchInvoiceSetupTabs,
} from './promo-scenario-utils.mjs';
import { pickNarration } from './promo-narration.mjs';

const POS_DEMO_SEARCH = 'Panadol';

const T_EN = {
  intro:
    'Payilo Pharmacy — offline desktop billing for medical stores. Sign in with email and password, then you are ready to bill with batch and expiry on every receipt.',
  products:
    'Add the medicine catalog in Products — brand, generic name, and pieces per pack. Stock comes in later from Purchases.',
  pos: 'Open POS at the counter. Search by brand name or scan a barcode.',
  'pos-sale':
    'Type a medicine name — for example Panadol — and press Enter. It joins the bill with the correct batch. Quantity is in pieces.',
  'pos-save':
    'With cash selected, press F9 to save. Confirm with the cashier PIN, then the receipt prints batch and expiry lines.',
  sales: 'Use Sales to find past bills and reprint receipts anytime.',
  purchases: 'Record stock-in from suppliers with packs, optional FOC bonus, batch numbers, and expiry on each line.',
  customers: 'Manage patient accounts and credit balances under Customers.',
  suppliers: 'Keep your distributor list and payables under Suppliers.',
  'stock-report':
    'Stock Report shows quantity, batch, expiry, and low-stock status together.',
  'sales-report': 'Sales Report gives day-wise totals, top items, and a full bill list.',
  'invoice-setup':
    'Invoice Setup controls shop name, logo, footer, thermal receipts, and A4 invoices.',
  settings: 'Settings turns modules on or off and manages tax, PIN, and license check-in.',
  expenses: 'Record rent, salary, and running costs in Expenses.',
  about: 'Payilo Pharmacy — install once, bill every day. Visit payilo dot vercel dot app.',
};

const T_UR_ROMAN = {
  intro:
    'Payilo Pharmacy — medical store ke liye offline desktop billing. Email aur password se sign in karein, phir har bill par batch aur expiry ke saath billing shuru.',
  products:
    'Products screen par medicine catalog add karein — brand, generic, pieces per pack. Stock baad mein Purchases se aati hai.',
  pos: 'Counter par POS kholen. Brand name se search karein ya barcode scan karein.',
  'pos-sale':
    'Medicine ka naam likhein — jaise Panadol — aur Enter dabayein. Item batch ke saath bill mein add ho jata hai; qty pieces mein.',
  'pos-save':
    'Cash par F9 se bill save karein, cashier PIN se confirm karein. Receipt par batch aur expiry print hoti hai.',
  sales: 'Sales screen par purani bills dhundhein aur dubara print karein.',
  purchases: 'Purchases se supplier se aaya maal packs, FOC, batch aur expiry ke saath record karein.',
  customers: 'Customers par udhaar accounts aur patient details manage karein.',
  suppliers: 'Suppliers list mein distributors aur payables track karein.',
  'stock-report':
    'Stock Report par quantity, batch, expiry aur low stock alerts dekhein.',
  'sales-report': 'Sales Report se din, top items aur bill list dekh sakte hain.',
  'invoice-setup':
    'Invoice Setup par shop name, logo, footer, thermal receipt aur A4 invoice set karein.',
  settings:
    'Settings se modules, tax, Manager PIN aur license check-in manage karein.',
  expenses: 'Expenses mein rent, salary aur shop ke kharch record karein.',
  about:
    'Payilo Pharmacy — ek dafa install, rozana billing. Website: payilo dot vercel dot app.',
};

const T_UR_SCRIPT = {
  intro:
    'پےیلو فارمیسی — میڈیکل اسٹور کے لیے آف لائن ڈیسک ٹاپ بلنگ۔ ای میل اور پاس ورڈ سے سائن ان کریں، پھر ہر بل پر بیچ اور ایکسپائری کے ساتھ بلنگ شروع کریں۔',
  products:
    'پروڈکٹس میں دوائیں کی فہرست شامل کریں — برانڈ، جنریک نام، پیک میں پیسز۔ اسٹاک بعد میں پرچیزز سے آتی ہے۔',
  pos: 'کاؤنٹر پر POS کھولیں۔ برانڈ نام سے تلاش کریں یا بارکوڈ اسکین کریں۔',
  'pos-sale':
    'دوا کا نام لکھیں — جیسے Panadol — اور Enter دبائیں۔ آئٹم صحیح بیچ کے ساتھ بل میں شامل ہو جاتا ہے؛ مقدار پیسز میں۔',
  'pos-save':
    'کیش پر F9 سے بل محفوظ کریں، کیشیر PIN سے تصدیق کریں۔ رسید پر بیچ اور ایکسپائری پرنٹ ہوتی ہے۔',
  sales: 'سیلز اسکرین سے پرانے بل تلاش کریں اور دوبارہ پرنٹ کریں۔',
  purchases: 'پرچیزز میں سپلائر سے آیا مال پیک، FOC، بیچ اور ایکسپائری کے ساتھ ریکارڈ کریں۔',
  customers: 'کسٹمرز میں ادھار اکاؤنٹس اور مریض کی تفصیلات منظم کریں۔',
  suppliers: 'سپلائرز لسٹ میں ڈسٹریبیوٹرز اور واجبات ٹریک کریں۔',
  'stock-report':
    'اسٹاک رپورٹ میں مقدار، بیچ، ایکسپائری اور کم اسٹاک کی اطلاع دیکھیں۔',
  'sales-report': 'سیلز رپورٹ سے روزانہ کل، ٹاپ آئٹمز اور بل کی فہرست دیکھیں۔',
  'invoice-setup':
    'انوائس سیٹ اپ میں دکان کا نام، لوگو، فوٹر، تھرمل رسید اور A4 انوائس مقرر کریں۔',
  settings:
    'سیٹنگز سے ماڈیولز، ٹیکس، مینیجر PIN اور لائسنس چیک اِن منظم کریں۔',
  expenses: 'اخراجات میں rent، salary اور دکان کے خرچ ریکارڈ کریں۔',
  about:
    'پےیلو فارمیسی — ایک بار انسٹال، روزانہ بلنگ۔ ویب سائٹ: payilo dot vercel dot app.',
};

export function getPharmacyPromoSteps(lang = 'en') {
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
