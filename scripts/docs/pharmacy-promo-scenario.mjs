/**
 * Payilo Pharmacy promo video — narration + UI actions per scene.
 * Scene list / enable-disable: scripts/docs/pharmacy-promo-config.mjs
 * Voices: scripts/docs/promo-voices.mjs
 */
import { ensurePosWithItem, go, pressKeyWithCursor } from './promo-scenario-utils.mjs';
import { pickNarration } from './promo-narration.mjs';

const POS_DEMO_SEARCH = 'Panadol';

const T_EN = {
  intro:
    'Payilo Pharmacy — offline desktop billing for medical stores, with batch and expiry on every receipt.',
  products:
    'Add medicines in Products — brand, generic name, pieces per pack, batch, and expiry date.',
  pos: 'Open POS at the counter. Search by brand name or scan a barcode.',
  'pos-sale':
    'Type a medicine name — for example Panadol — and press Enter. It joins the bill with the correct batch.',
  'pos-save':
    'With cash selected, press F9 to save. The receipt prints batch and expiry lines.',
  sales: 'Use Sales to find past bills and reprint receipts anytime.',
  purchases: 'Record stock-in from suppliers with batch numbers and expiry on each line.',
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
    'Payilo Pharmacy — medical store ke liye offline desktop billing. Har bill par batch aur expiry ke saath.',
  products:
    'Products screen par medicines add karein — brand, generic, pieces per pack, batch aur expiry ke saath.',
  pos: 'Counter par POS kholen. Brand name se search karein ya barcode scan karein.',
  'pos-sale':
    'Medicine ka naam likhein — jaise Panadol — aur Enter dabayein. Item batch ke saath bill mein add ho jata hai.',
  'pos-save':
    'Cash payment par F9 se bill save karein. Receipt par batch aur expiry print hoti hai.',
  sales: 'Sales screen par purani bills dhundhein aur dubara print karein.',
  purchases: 'Purchases se supplier se aaya maal batch aur expiry ke saath record karein.',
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
    'پےیلو فارمیسی — میڈیکل اسٹور کے لیے آف لائن ڈیسک ٹاپ بلنگ۔ ہر بل پر بیچ نمبر اور ایکسپائری کے ساتھ۔',
  products:
    'پروڈکٹس میں دوائیں شامل کریں — برانڈ، جنریک نام، پیک میں پیسز، بیچ اور ایکسپائری۔',
  pos: 'کاؤنٹر پر POS کھولیں۔ برانڈ نام سے تلاش کریں یا بارکوڈ اسکین کریں۔',
  'pos-sale':
    'دوا کا نام لکھیں — جیسے Panadol — اور Enter دبائیں۔ آئٹم صحیح بیچ کے ساتھ بل میں شامل ہو جاتا ہے۔',
  'pos-save':
    'کیش منتخب کریں اور F9 سے بل محفوظ کریں۔ رسید پر بیچ اور ایکسپائری پرنٹ ہوتی ہے۔',
  sales: 'سیلز اسکرین سے پرانے بل تلاش کریں اور دوبارہ پرنٹ کریں۔',
  purchases: 'پرچیزز میں سپلائر سے آیا مال بیچ اور ایکسپائری کے ساتھ ریکارڈ کریں۔',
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
      async run(page, ctx) {
        await go(page, ctx, '/auth', 800);
      },
    },
    {
      id: 'products',
      text: t.products,
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/products', 1400);
      },
    },
    {
      id: 'pos',
      text: t.pos,
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/pos', 1200);
        ctx._posCartReady = false;
      },
    },
    {
      id: 'pos-sale',
      text: t['pos-sale'],
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await ensurePosWithItem(page, ctx, POS_DEMO_SEARCH);
      },
    },
    {
      id: 'pos-save',
      text: t['pos-save'],
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await ensurePosWithItem(page, ctx, POS_DEMO_SEARCH);
        await pressKeyWithCursor(page, ctx, 'F9');
        await ctx.sleep(2000);
      },
    },
    {
      id: 'sales',
      text: t.sales,
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/sales', 1400);
      },
    },
    {
      id: 'purchases',
      text: t.purchases,
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/purchases', 1400);
      },
    },
    {
      id: 'customers',
      text: t.customers,
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/customers', 1400);
      },
    },
    {
      id: 'suppliers',
      text: t.suppliers,
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/suppliers', 1400);
      },
    },
    {
      id: 'stock-report',
      text: t['stock-report'],
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/stock-report', 1600);
      },
    },
    {
      id: 'sales-report',
      text: t['sales-report'],
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/sales-report', 1400);
      },
    },
    {
      id: 'invoice-setup',
      text: t['invoice-setup'],
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/templates', 1400);
      },
    },
    {
      id: 'settings',
      text: t.settings,
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/settings', 1400);
      },
    },
    {
      id: 'expenses',
      text: t.expenses,
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/expenses', 1400);
      },
    },
    {
      id: 'about',
      text: t.about,
      async run(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/about', 1000);
      },
    },
  ];
}
