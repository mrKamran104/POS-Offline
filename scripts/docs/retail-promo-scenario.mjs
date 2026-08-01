/**
 * Payilo Retail promo video — narration + UI actions per scene.
 */
import { ensurePosWithItem, go, pressKeyWithCursor } from './promo-scenario-utils.mjs';

const POS_DEMO_SEARCH = 'Rice';

export function getRetailPromoSteps(lang = 'en') {
  const t =
    lang === 'ur'
      ? {
          intro:
            'Payilo Retail — har shop ke liye offline desktop billing. Tez counter, stock aur reports ek hi system mein.',
          products:
            'Products mein items add karein — naam, barcode, rate aur stock ke saath.',
          pos: 'Counter par POS kholen. Naam se search karein ya barcode scan karein.',
          'pos-sale':
            'Item search karein — jaise Basmati Rice — aur Enter dabayein. Item bill mein add ho jata hai.',
          'pos-save':
            'Cash payment select karein aur F9 se bill save karein. Receipt turant print ho sakti hai.',
          sales: 'Sales screen par purani bills dhundhein aur dubara print karein.',
          purchases: 'Purchases se supplier se aaya maal record karein — stock automatic barhta hai.',
          customers: 'Customers par udhaar accounts aur balance manage karein.',
          suppliers: 'Suppliers list mein distributors aur payables track karein.',
          'stock-report': 'Stock Report par quantity aur low-stock items dekhein.',
          'sales-report': 'Sales Report se din, top items aur bill list dekh sakte hain.',
          'invoice-setup':
            'Invoice Setup par shop name, logo aur thermal receipt layout set karein.',
          settings: 'Settings se modules, tax aur license check-in manage karein.',
          expenses: 'Expenses mein rent, salary aur shop ke kharch record karein.',
          about:
            'Payilo Retail — ek dafa install, rozana billing. Website: payilo dot vercel dot app.',
        }
      : {
          intro:
            'Payilo Retail — offline desktop billing for shops. Fast counter sales, stock, and reports in one system.',
          products:
            'Add items in Products — name, barcode, price, and opening stock.',
          pos: 'Open POS at the counter. Search by name or scan a barcode.',
          'pos-sale':
            'Search for an item — for example Basmati Rice — and press Enter. It is added to the bill.',
          'pos-save':
            'Select cash payment and press F9 to save. Your receipt can print immediately.',
          sales: 'Use Sales to find past bills and reprint receipts anytime.',
          purchases: 'Record stock-in from suppliers — inventory updates automatically.',
          customers: 'Manage customer accounts and credit balances under Customers.',
          suppliers: 'Track distributors and payables under Suppliers.',
          'stock-report': 'Stock Report shows quantities and low-stock items.',
          'sales-report': 'Sales Report gives day-wise totals, top items, and a bill list.',
          'invoice-setup':
            'Invoice Setup controls your shop name, logo, and thermal receipt layout.',
          settings: 'Settings turns modules on or off and manages tax and license check-in.',
          expenses: 'Record rent, salary, and running costs in Expenses.',
          about:
            'Payilo Retail — install once, bill every day. Visit payilo dot vercel dot app.',
        };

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
