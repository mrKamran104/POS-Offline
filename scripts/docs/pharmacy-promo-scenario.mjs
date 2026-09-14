/**
 * Payilo Pharmacy promo video — narration + UI actions per scene.
 * Scene list / enable-disable: scripts/docs/pharmacy-promo-config.mjs
 * Configs: docs/customer/marketing/pharmacy-video-{short|long|howto}.config.json
 * Voices: scripts/docs/promo-voices.mjs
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

const POS_DEMO_SEARCH = 'Panadol';

const T_EN = {
  intro:
    'Payilo Pharmacy — offline desktop billing for medical stores. Sign in with email and password, then you are ready to bill from the counter without relying on the internet.',
  products:
    'Products holds your medicine catalog — brand, generic name, barcode, and pieces per pack. Stock is not entered here; it comes later from Purchases or Stock Adjust.',
  'products-add':
    'To add a medicine, fill the catalog form — name, generic, item code, pieces per pack, and price — then press Save. The item is ready for stock-in next.',
  purchases:
    'Purchases is where supplier stock arrives — packs, optional FOC, batch number, and expiry on each line.',
  'purchases-add':
    'Open New Purchase, choose the supplier, search a medicine, and add the line. Enter packs, batch, and expiry here before you save the bill.',
  'stock-adjust':
    'Stock Adjust corrects on-hand quantity in pieces. Use Opening for first stock, or Adjustment for count fixes — with batch and expiry when needed.',
  pos: 'Open POS at the counter. Search by brand name or scan a barcode.',
  'pos-sale':
    'Type a medicine name — for example Panadol — and press Enter. Quantity is in pieces, and the system picks the right batch.',
  'pos-save':
    'With cash selected, press F9 to save the bill, then confirm with the cashier PIN. The bill is stored and ready to print.',
  sales: 'Sales keeps every bill — search by number or date, open a bill, and reprint anytime a customer asks.',
  'sales-open':
    'Click any bill in the list to open the detail on the right — customer, lines, payment, and totals.',
  'sales-reprint':
    'Press Receipt to open the thermal preview. Review the printed bill on screen, then print or close. This is how you reprint old bills.',
  customers: 'Customers tracks patient accounts and credit balances in one place.',
  suppliers: 'Suppliers keeps your distributor list and payables tidy.',
  'stock-report':
    'Stock Report shows on-hand quantity with batch, expiry, and short-stock status so near-expiry medicine is easy to spot.',
  'stock-report-filter':
    'Use the Report filter to switch views — Short stock, Expiring soon, and more — so you only see what needs action.',
  'sales-report':
    'Sales Report covers day totals, top items, and the full bill list for the period you choose.',
  'sales-report-filter':
    'Change the Period — today, last seven days, this month — and switch report types such as Item History to drill into one medicine.',
  'invoice-setup':
    'Invoice Setup is usually configured at install — shop name, logo, thermal width, and A4 layout. Most shops rarely open this again.',
  settings: 'Settings turns modules on or off and covers tax, PIN, and license check-in.',
  expenses: 'Expenses records rent, salary, and day-to-day shop costs.',
  about: 'Payilo Pharmacy — install once, bill every day. Visit payilo dot vercel dot app.',
};

const T_UR_ROMAN = {
  intro:
    'Payilo Pharmacy — medical store ke liye offline desktop billing. Email aur password se sign in karein, phir internet ke baghair counter se bill karein.',
  products:
    'Products par medicine catalog — brand, generic, barcode, pieces per pack. Yahan stock nahi; stock Purchases ya Stock Adjust se aati hai.',
  'products-add':
    'Nayi medicine add karne ke liye form bharein — naam, generic, item code, pieces per pack, price — phir Save. Stock baad mein add hogi.',
  purchases:
    'Purchases mein supplier se aaya maal — packs, FOC, batch aur expiry har line par.',
  'purchases-add':
    'New Purchase kholen, supplier chunein, medicine search karke line add karein. Packs, batch aur expiry yahan enter karke save karein.',
  'stock-adjust':
    'Stock Adjust se on-hand quantity pieces mein theek karein. Opening pehli stock ke liye, Adjustment count fix ke liye — batch aur expiry ke saath.',
  pos: 'Counter par POS kholen. Brand name se search karein ya barcode scan karein.',
  'pos-sale':
    'Medicine ka naam likhein — jaise Panadol — aur Enter dabayein. Qty pieces mein; system sahi batch pick karta hai.',
  'pos-save':
    'Cash par F9 se bill save karein, cashier PIN se confirm karein. Bill save ho jati hai aur print ke liye ready.',
  sales: 'Sales par purani bills dhundhein, kholen, aur customer ke kehne par dubara print karein.',
  'sales-open':
    'List se koi bill click karein — detail right side par: customer, lines, payment aur total.',
  'sales-reprint':
    'Receipt button dabayein — thermal preview khulti hai. Screen par bill dekhein, print karein ya band karein. Purani bills aise reprint hoti hain.',
  customers: 'Customers par udhaar accounts aur patient details manage karein.',
  suppliers: 'Suppliers list mein distributors aur payables track karein.',
  'stock-report':
    'Stock Report par quantity, batch, expiry aur short stock dekhein — near-expiry asani se nazar aati hai.',
  'stock-report-filter':
    'Report filter se Short stock, Expiring soon wagaira chunein — sirf wohi dikhe jo action maangta hai.',
  'sales-report': 'Sales Report se din ke totals, top items aur bill list dekhein.',
  'sales-report-filter':
    'Period badlein — aaj, last 7 days, this month — aur Item History jaisi report type se ek medicine drill karein.',
  'invoice-setup':
    'Invoice Setup aksar install par set hota hai — shop name, logo, thermal, A4. Rozana iski zaroorat nahi.',
  settings: 'Settings se modules, tax, PIN aur license check-in manage karein.',
  expenses: 'Expenses mein rent, salary aur shop ke kharch record karein.',
  about: 'Payilo Pharmacy — ek dafa install, rozana billing. Website: payilo dot vercel dot app.',
};

const T_UR_SCRIPT = {
  intro:
    'پےیلو فارمیسی — میڈیکل اسٹور کے لیے آف لائن ڈیسک ٹاپ بلنگ۔ ای میل اور پاس ورڈ سے سائن ان کریں، پھر انٹرنیٹ کے بغیر کاؤنٹر سے بل کریں۔',
  products:
    'پروڈکٹس میں دواؤں کی فہرست — برانڈ، جنریک، بارکوڈ، پیک میں پیسز۔ یہاں اسٹاک نہیں؛ اسٹاک پرچیزز یا اسٹاک ایڈجسٹ سے آتی ہے۔',
  'products-add':
    'نئی دوا شامل کرنے کے لیے فارم بھریں — نام، جنریک، آئٹم کوڈ، پیک میں پیسز، قیمت — پھر محفوظ کریں۔ اسٹاک بعد میں آئے گی۔',
  purchases:
    'پرچیزز میں سپلائر سے آیا مال — پیک، FOC، بیچ اور ایکسپائری ہر لائن پر۔',
  'purchases-add':
    'نیو پرچیز کھولیں، سپلائر چنیں، دوا تلاش کر کے لائن شامل کریں۔ پیک، بیچ اور ایکسپائری یہاں درج کر کے محفوظ کریں۔',
  'stock-adjust':
    'اسٹاک ایڈجسٹ سے موجودہ مقدار پیسز میں درست کریں۔ اوپننگ پہلی اسٹاک کے لیے، ایڈجسٹمنٹ گنتی ٹھیک کرنے کے لیے — بیچ اور ایکسپائری کے ساتھ۔',
  pos: 'کاؤنٹر پر POS کھولیں۔ برانڈ نام سے تلاش کریں یا بارکوڈ اسکین کریں۔',
  'pos-sale':
    'دوا کا نام لکھیں — جیسے Panadol — اور Enter دبائیں۔ مقدار پیسز میں؛ سسٹم درست بیچ چنتا ہے۔',
  'pos-save':
    'کیش پر F9 سے بل محفوظ کریں، کیشیر PIN سے تصدیق کریں۔ بل محفوظ ہو جاتا ہے اور پرنٹ کے لیے تیار۔',
  sales: 'سیلز سے پرانے بل تلاش کریں، کھولیں، اور گاہک کے کہنے پر دوبارہ پرنٹ کریں۔',
  'sales-open':
    'فہرست سے کوئی بل کلک کریں — تفصیل دائیں جانب: گاہک، لائنز، ادائیگی اور کل۔',
  'sales-reprint':
    'Receipt دبائیں — تھرمل پیش منظر کھلتا ہے۔ اسکرین پر بل دیکھیں، پرنٹ کریں یا بند کریں۔ پرانے بل ایسے دوبارہ چھپتے ہیں۔',
  customers: 'کسٹمرز میں ادھار اکاؤنٹس اور مریض کی تفصیلات منظم کریں۔',
  suppliers: 'سپلائرز لسٹ میں ڈسٹریبیوٹرز اور واجبات ٹریک کریں۔',
  'stock-report':
    'اسٹاک رپورٹ میں مقدار، بیچ، ایکسپائری اور شارٹ اسٹاک دیکھیں — قریب ختم ہونے والی دوا آسان نظر آتی ہے۔',
  'stock-report-filter':
    'رپورٹ فلٹر سے شارٹ اسٹاک، جلد ختم ہونے والی وغیرہ چنیں — صرف وہی دکھے جس پر کارروائی درکار ہو۔',
  'sales-report': 'سیلز رپورٹ سے روزانہ کل، ٹاپ آئٹمز اور بل کی فہرست دیکھیں۔',
  'sales-report-filter':
    'مدت بدلیں — آج، آخری سات دن، یہ مہینہ — اور آئٹم ہسٹری جیسی رپورٹ سے ایک دوا دیکھیں۔',
  'invoice-setup':
    'انوائس سیٹ اپ عموماً انسٹال پر سیٹ ہوتا ہے — دکان کا نام، لوگو، تھرمل، A4۔ روزانہ اس کی ضرورت نہیں۔',
  settings: 'سیٹنگز سے ماڈیولز، ٹیکس، PIN اور لائسنس چیک اِن منظم کریں۔',
  expenses: 'اخراجات میں rent، salary اور دکان کے خرچ ریکارڈ کریں۔',
  about: 'پےیلو فارمیسی — ایک بار انسٹال، روزانہ بلنگ۔ ویب سائٹ: payilo dot vercel dot app.',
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
      id: 'products-add',
      text: t['products-add'],
      async prepare(page, ctx) {
        await ctx.ensureAuth(page);
        await go(page, ctx, '/products', 450);
      },
      async run(page, ctx) {
        // Stay on Products (prepare); fill + save on camera.
        await demoAddCatalogProduct(page, ctx);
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
        await demoPurchaseAddLine(page, ctx);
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
        await demoStockAdjustOpening(page, ctx);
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
        await demoStockReportFilters(page, ctx, 'pharmacy');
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
