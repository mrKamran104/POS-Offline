/**
 * Payilo Retail promo video — narration + UI actions per scene.
 * Scene list: scripts/docs/retail-promo-config.mjs
 * Configs: docs/customer/marketing/retail-video-{short|long|howto}.config.json
 */
import {
  addPosDemoItem,
  confirmBillPin,
  demoAddCatalogProduct,
  demoOpenFirstSale,
  demoPurchaseAddLine,
  demoSalesReportFilters,
  demoSalesReprintReceipt,
  demoStockAdjustOpening,
  demoStockReportFilters,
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

const POS_DEMO_SEARCH = 'Rice';

const T_EN = {
  intro:
    'Payilo Retail — offline desktop billing for shops. Sign in with email and password, then bill from the counter without relying on the internet.',
  products:
    'Products holds your item catalog — name, barcode, unit, and price. Stock is not entered here; it comes later from Purchases or Stock Adjust.',
  'products-add':
    'To add an item, fill the catalog form — name, item code, and price — then press Save. Bring stock in next with Purchases or Stock Adjust.',
  purchases:
    'Purchases is where supplier stock arrives — quantities update on hand, and you can mark FOC for free bonus lines.',
  'purchases-add':
    'Open New Purchase, choose the supplier, search an item, and add the line. Enter quantity here before you save the bill.',
  'stock-adjust':
    'Stock Adjust corrects on-hand quantity. Use Opening for first stock, or Adjustment when a physical count does not match the system.',
  pos: 'Open POS at the counter. Search by name or scan a barcode.',
  'pos-sale':
    'Search for an item — for example Basmati Rice — and press Enter. It joins the bill ready to sell.',
  'pos-save':
    'With cash selected, press F9 to save the bill, then confirm with the cashier PIN. The bill is stored and ready to print.',
  sales: 'Sales keeps every bill — search by number or date, open a bill, and reprint anytime a customer asks.',
  'sales-open':
    'Click any bill in the list to open the detail on the right — customer, lines, payment, and totals.',
  'sales-reprint':
    'Press Receipt to open the thermal preview. Review the printed bill on screen, then print or close. This is how you reprint old bills.',
  customers: 'Customers tracks shop accounts and credit balances in one place.',
  suppliers: 'Suppliers keeps your distributor list and payables tidy.',
  'stock-report':
    'Stock Report shows on-hand quantity and short-stock status so you know what to reorder.',
  'stock-report-filter':
    'Use the Report filter to switch views — Short stock, Out of stock, and more — so you only see what needs action.',
  'sales-report':
    'Sales Report covers day totals, top items, and the full bill list for the period you choose.',
  'sales-report-filter':
    'Change the Period — today, last seven days, this month — and switch report types such as Item History to drill into one item.',
  'invoice-setup':
    'Invoice Setup is usually configured at install — shop name, logo, thermal width, and A4 layout. Most shops rarely open this again.',
  settings: 'Settings turns modules on or off and covers tax, PIN, and license check-in.',
  expenses: 'Expenses records rent, salary, and day-to-day shop costs.',
  about: 'Payilo Retail — install once, bill every day. Visit payilo dot vercel dot app.',
};

const T_UR_ROMAN = {
  intro:
    'Payilo Retail — har shop ke liye offline desktop billing. Email aur password se sign in karein, phir internet ke baghair counter se bill karein.',
  products:
    'Products par item catalog — naam, barcode, unit, price. Yahan stock nahi; stock Purchases ya Stock Adjust se aati hai.',
  'products-add':
    'Naya item add karne ke liye form bharein — naam, item code, price — phir Save. Stock baad mein Purchases ya Stock Adjust se.',
  purchases:
    'Purchases mein supplier se aaya maal — quantity on-hand update hoti hai; FOC se free bonus line mark karein.',
  'purchases-add':
    'New Purchase kholen, supplier chunein, item search karke line add karein. Quantity enter karke save karein.',
  'stock-adjust':
    'Stock Adjust se on-hand quantity theek karein. Opening pehli stock ke liye, Adjustment jab physical count match na kare.',
  pos: 'Counter par POS kholen. Naam se search karein ya barcode scan karein.',
  'pos-sale':
    'Item search karein — jaise Basmati Rice — aur Enter dabayein. Item bill mein add ho jata hai.',
  'pos-save':
    'Cash par F9 se bill save karein, cashier PIN se confirm karein. Bill save ho jati hai aur print ke liye ready.',
  sales: 'Sales par purani bills dhundhein, kholen, aur customer ke kehne par dubara print karein.',
  'sales-open':
    'List se koi bill click karein — detail right side par: customer, lines, payment aur total.',
  'sales-reprint':
    'Receipt button dabayein — thermal preview khulti hai. Screen par bill dekhein, print karein ya band karein. Purani bills aise reprint hoti hain.',
  customers: 'Customers par udhaar accounts aur balance manage karein.',
  suppliers: 'Suppliers list mein distributors aur payables track karein.',
  'stock-report':
    'Stock Report par quantity aur short stock dekhein — reorder asani se pata chalta hai.',
  'stock-report-filter':
    'Report filter se Short stock, Out of stock wagaira chunein — sirf wohi dikhe jo action maangta hai.',
  'sales-report': 'Sales Report se din ke totals, top items aur bill list dekhein.',
  'sales-report-filter':
    'Period badlein — aaj, last 7 days, this month — aur Item History jaisi report type se ek item drill karein.',
  'invoice-setup':
    'Invoice Setup aksar install par set hota hai — shop name, logo, thermal, A4. Rozana iski zaroorat nahi.',
  settings: 'Settings se modules, tax, PIN aur license check-in manage karein.',
  expenses: 'Expenses mein rent, salary aur shop ke kharch record karein.',
  about: 'Payilo Retail — ek dafa install, rozana billing. Website: payilo dot vercel dot app.',
};

const T_UR_SCRIPT = {
  intro:
    'پےیلو ریٹیل — ہر دکان کے لیے آف لائن ڈیسک ٹاپ بلنگ۔ ای میل اور پاس ورڈ سے سائن ان کریں، پھر انٹرنیٹ کے بغیر کاؤنٹر سے بل کریں۔',
  products:
    'پروڈکٹس میں آئٹم کیٹلاگ — نام، بارکوڈ، یونٹ، قیمت۔ یہاں اسٹاک نہیں؛ اسٹاک پرچیزز یا اسٹاک ایڈجسٹ سے آتی ہے۔',
  'products-add':
    'نیا آئٹم شامل کرنے کے لیے فارم بھریں — نام، آئٹم کوڈ، قیمت — پھر محفوظ کریں۔ اسٹاک بعد میں پرچیزز یا اسٹاک ایڈجسٹ سے۔',
  purchases:
    'پرچیزز میں سپلائر سے آیا مال — مقدار اپ ڈیٹ ہوتی ہے؛ FOC سے مفت بونس لائن۔',
  'purchases-add':
    'نیو پرچیز کھولیں، سپلائر چنیں، آئٹم تلاش کر کے لائن شامل کریں۔ مقدار درج کر کے محفوظ کریں۔',
  'stock-adjust':
    'اسٹاک ایڈجسٹ سے موجودہ مقدار درست کریں۔ اوپننگ پہلی اسٹاک کے لیے، ایڈجسٹمنٹ جب فزیکل گنتی میچ نہ کرے۔',
  pos: 'کاؤنٹر پر POS کھولیں۔ نام سے تلاش کریں یا بارکوڈ اسکین کریں۔',
  'pos-sale':
    'آئٹم تلاش کریں — جیسے Basmati Rice — اور Enter دبائیں۔ آئٹم بل میں شامل ہو جاتا ہے۔',
  'pos-save':
    'کیش پر F9 سے بل محفوظ کریں، کیشیر PIN سے تصدیق کریں۔ بل محفوظ ہو جاتا ہے اور پرنٹ کے لیے تیار۔',
  sales: 'سیلز سے پرانے بل تلاش کریں، کھولیں، اور گاہک کے کہنے پر دوبارہ پرنٹ کریں۔',
  'sales-open':
    'فہرست سے کوئی بل کلک کریں — تفصیل دائیں جانب: گاہک، لائنز، ادائیگی اور کل۔',
  'sales-reprint':
    'Receipt دبائیں — تھرمل پیش منظر کھلتا ہے۔ اسکرین پر بل دیکھیں، پرنٹ کریں یا بند کریں۔ پرانے بل ایسے دوبارہ چھپتے ہیں۔',
  customers: 'کسٹمرز میں ادھار اکاؤنٹس اور بیلنس منظم کریں۔',
  suppliers: 'سپلائرز لسٹ میں ڈسٹریبیوٹرز اور واجبات ٹریک کریں۔',
  'stock-report':
    'اسٹاک رپورٹ میں مقدار اور شارٹ اسٹاک دیکھیں — ری آرڈر آسان پتہ چلتا ہے۔',
  'stock-report-filter':
    'رپورٹ فلٹر سے شارٹ اسٹاک، آؤٹ آف اسٹاک وغیرہ چنیں — صرف وہی دکھے جس پر کارروائی درکار ہو۔',
  'sales-report': 'سیلز رپورٹ سے روزانہ کل، ٹاپ آئٹمز اور بل کی فہرست دیکھیں۔',
  'sales-report-filter':
    'مدت بدلیں — آج، آخری سات دن، یہ مہینہ — اور آئٹم ہسٹری جیسی رپورٹ سے ایک آئٹم دیکھیں۔',
  'invoice-setup':
    'انوائس سیٹ اپ عموماً انسٹال پر سیٹ ہوتا ہے — دکان کا نام، لوگو، تھرمل، A4۔ روزانہ اس کی ضرورت نہیں۔',
  settings: 'سیٹنگز سے ماڈیولز، ٹیکس، PIN اور لائسنس چیک اِن منظم کریں۔',
  expenses: 'اخراجات میں rent، salary اور دکان کے خرچ ریکارڈ کریں۔',
  about: 'پےیلو ریٹیل — ایک بار انسٹال، روزانہ بلنگ۔ ویب سائٹ: payilo dot vercel dot app.',
};

const RETAIL_DEMO_PRODUCT = {
  name: 'Demo Hand Wash',
  sku: 'DEMO-HW-1',
  trade: '120',
  retail: '180',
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
      id: 'products-add',
      text: t['products-add'],
      async prepare(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/products', 450);
      },
      async run(page, ctx) {
        await demoAddCatalogProduct(page, ctx, RETAIL_DEMO_PRODUCT);
      },
    },
    routeScene('purchases', t.purchases, '/purchases'),
    {
      id: 'purchases-add',
      text: t['purchases-add'],
      async prepare(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/purchases', 450);
      },
      async run(page, ctx) {
        await demoPurchaseAddLine(page, ctx, 'Cooking Oil');
      },
    },
    {
      id: 'stock-adjust',
      text: t['stock-adjust'],
      async prepare(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/stock-adjust', 450);
      },
      async run(page, ctx) {
        await demoStockAdjustOpening(page, ctx, 'Rice');
      },
    },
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
    {
      id: 'sales-open',
      text: t['sales-open'],
      async prepare(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/sales', 450);
      },
      async run(page, ctx) {
        await demoOpenFirstSale(page, ctx);
      },
    },
    {
      id: 'sales-reprint',
      text: t['sales-reprint'],
      async prepare(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/sales', 450);
      },
      async run(page, ctx) {
        await demoSalesReprintReceipt(page, ctx);
      },
    },
    routeScene('customers', t.customers, '/customers'),
    routeScene('suppliers', t.suppliers, '/suppliers'),
    routeScene('stock-report', t['stock-report'], '/stock-report', 550),
    {
      id: 'stock-report-filter',
      text: t['stock-report-filter'],
      async prepare(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/stock-report', 500);
      },
      async run(page, ctx) {
        await demoStockReportFilters(page, ctx, 'retail');
      },
    },
    routeScene('sales-report', t['sales-report'], '/sales-report'),
    {
      id: 'sales-report-filter',
      text: t['sales-report-filter'],
      async prepare(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/sales-report', 500);
      },
      async run(page, ctx) {
        await demoSalesReportFilters(page, ctx);
      },
    },
    {
      id: 'invoice-setup',
      text: t['invoice-setup'],
      async prepare(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/templates', 450);
      },
      async run(page, ctx) {
        await switchInvoiceSetupTabs(page, ctx);
      },
    },
    routeScene('settings', t.settings, '/settings'),
    routeScene('expenses', t.expenses, '/expenses'),
    routeScene('about', t.about, '/about', 400),
  ];
}
