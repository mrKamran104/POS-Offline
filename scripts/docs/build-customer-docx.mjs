/**
 * Build Payilo Retail & Payilo Pharmacy Word guides (shop-owner friendly).
 *
 * Usage:
 *   node scripts/docs/build-customer-docx.mjs
 *   node scripts/docs/build-customer-docx.mjs --screenshots
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  HorizontalPositionAlign,
  HorizontalPositionRelativeFrom,
  ImageRun,
  LevelFormat,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableOfContents,
  TableRow,
  TextRun,
  TextWrappingType,
  UnderlineType,
  VerticalAlign,
  VerticalPositionAlign,
  VerticalPositionRelativeFrom,
  WidthType,
} from 'docx';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const assetsRoot = path.join(root, 'docs/customer/assets');
const LOGO_SRC = path.join(root, 'public/PayiloLogo_1.png');

/** Watermark display size in Word (px). Source aspect ≈ 288×256. Centered, no rotation. */
const WM_W = 340;
const WM_H = Math.round(WM_W * (256 / 288));
/** Visual strength: ~15% logo + 85% white (lighter watermark). */
const WM_OPACITY = 0.15;

const PLACEHOLDER = {
  preparedFor: '________________',
  support: '________________',
  version: '1.0.0',
};

const WEBSITE = 'https://payilo.vercel.app/';
const WEBSITE_LABEL = 'payilo.vercel.app';

/** Screenshots: same capture as promo video (source 1920×1080). */
const SHOT_W = 560;
const SHOT_H = Math.round(SHOT_W * (1080 / 1920));

/** A4 content width with 720 DXA side margins. */
const PAGE_W = 10466;
const PRIMARY = '0F766E';
const MUTED = '64748B';
const HEADER_BG = 'F0FDFA';
const BORDER = 'CBD5E1';

const thinBorder = { style: BorderStyle.SINGLE, size: 4, color: BORDER };
const borders = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };

function pageBreak() {
  return new Paragraph({ children: [new PageBreak()] });
}

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 360, after: 140 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: PRIMARY, space: 8 } },
    children: [new TextRun({ text, bold: true, color: PRIMARY, size: 32 })],
  });
}

function h2(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 80 },
    children: [new TextRun({ text, bold: true, color: '134E4A', size: 26 })],
  });
}

function p(text, opts = {}) {
  return new Paragraph({
    spacing: { after: 100, line: 276 },
    children: [
      new TextRun({
        text,
        size: 20,
        color: opts.muted ? MUTED : '1E293B',
        italics: opts.italics || false,
        bold: opts.bold || false,
      }),
    ],
  });
}

function bullet(text) {
  return new Paragraph({
    numbering: { reference: 'bullets', level: 0 },
    spacing: { after: 50 },
    children: [new TextRun({ text, size: 20, color: '1E293B' })],
  });
}

function numbered(text) {
  return new Paragraph({
    numbering: { reference: 'steps', level: 0 },
    spacing: { after: 60 },
    children: [new TextRun({ text, size: 20, color: '1E293B' })],
  });
}

function tip(text) {
  return new Paragraph({
    spacing: { before: 60, after: 120 },
    shading: { type: ShadingType.CLEAR, fill: 'ECFDF5' },
    border: { left: { style: BorderStyle.SINGLE, size: 24, color: PRIMARY, space: 8 } },
    indent: { left: 120 },
    children: [
      new TextRun({ text: 'Tip: ', bold: true, size: 19, color: PRIMARY }),
      new TextRun({ text, size: 19, color: '334155' }),
    ],
  });
}

function warn(text) {
  return new Paragraph({
    spacing: { before: 60, after: 120 },
    shading: { type: ShadingType.CLEAR, fill: 'FFF7ED' },
    border: { left: { style: BorderStyle.SINGLE, size: 24, color: 'EA580C', space: 8 } },
    indent: { left: 120 },
    children: [
      new TextRun({ text: 'Important: ', bold: true, size: 19, color: 'C2410C' }),
      new TextRun({ text, size: 19, color: '334155' }),
    ],
  });
}

function caption(text) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 160 },
    children: [new TextRun({ text, italics: true, size: 16, color: MUTED })],
  });
}

/** Clickable website link (survives Word → PDF). */
function websiteHyperlink(label = `Visit ${WEBSITE_LABEL}`, size = 20) {
  return new ExternalHyperlink({
    link: WEBSITE,
    children: [
      new TextRun({
        text: label,
        size,
        color: PRIMARY,
        underline: { type: UnderlineType.SINGLE },
      }),
    ],
  });
}

function linkParagraph(prefix = '') {
  return new Paragraph({
    spacing: { after: 100, line: 276 },
    children: [
      ...(prefix ? [new TextRun({ text: prefix, size: 20, color: '1E293B' })] : []),
      websiteHyperlink(`Visit ${WEBSITE_LABEL}`, 20),
    ],
  });
}

function screenshot(relPath, captionText) {
  const full = path.join(assetsRoot, relPath);
  if (!fs.existsSync(full)) {
    return [
      p(`[Screenshot missing: ${relPath} — run npm run docs:screenshots]`, {
        italics: true,
        muted: true,
      }),
    ];
  }
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 120, after: 40 },
      children: [
        new ImageRun({
          type: 'png',
          data: fs.readFileSync(full),
          transformation: { width: SHOT_W, height: SHOT_H },
          altText: { title: captionText || relPath, description: captionText || relPath, name: relPath },
        }),
      ],
    }),
    caption(captionText || path.basename(relPath, '.png')),
  ];
}

/** Short Overview: 2–3 one-line points (what / why / when). */
function overviewBlock({ what, why, when }) {
  return [
    new Paragraph({
      spacing: { before: 60, after: 80 },
      children: [new TextRun({ text: 'Overview', bold: true, size: 22, color: PRIMARY })],
    }),
    bullet(what),
    bullet(why),
    ...(when ? [bullet(when)] : []),
  ];
}

function cell(text, opts = {}) {
  const { bold = false, header = false, width, align = AlignmentType.LEFT } = opts;
  return new TableCell({
    borders,
    width: width ? { size: width, type: WidthType.DXA } : undefined,
    shading: header ? { type: ShadingType.CLEAR, fill: HEADER_BG } : undefined,
    verticalAlign: VerticalAlign.CENTER,
    margins: { top: 50, bottom: 50, left: 70, right: 70 },
    children: [
      new Paragraph({
        alignment: align,
        children: [
          new TextRun({
            text: String(text),
            bold: bold || header,
            size: 18,
            color: header ? PRIMARY : '1E293B',
          }),
        ],
      }),
    ],
  });
}

function dataTable(headers, rows, colWeights) {
  const widths = colWeights.map((w) => Math.floor(PAGE_W * w));
  const sum = widths.reduce((a, b) => a + b, 0);
  widths[widths.length - 1] += PAGE_W - sum;

  return new Table({
    width: { size: PAGE_W, type: WidthType.DXA },
    columnWidths: widths,
    layout: TableLayoutType.FIXED,
    rows: [
      new TableRow({
        tableHeader: true,
        children: headers.map((h, i) => cell(h, { header: true, width: widths[i] })),
      }),
      ...rows.map(
        (row) =>
          new TableRow({
            children: row.map((v, i) => cell(v, { width: widths[i] })),
          })
      ),
    ],
  });
}

function coverPage(productName, tagline) {
  return [
    new Paragraph({ spacing: { before: 1600 } }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 80 },
      children: [new TextRun({ text: productName, bold: true, size: 56, color: PRIMARY })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 200 },
      children: [new TextRun({ text: tagline, size: 24, color: MUTED })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      border: { bottom: { style: BorderStyle.SINGLE, size: 18, color: PRIMARY, space: 1 } },
      spacing: { after: 400 },
      children: [new TextRun({ text: 'User Guide', bold: true, size: 28 })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 200, after: 80 },
      children: [new TextRun({ text: `Version ${PLACEHOLDER.version}`, size: 20, color: MUTED })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 600, after: 120 },
      children: [
        new TextRun({ text: 'Prepared for:  ', bold: true, size: 20 }),
        new TextRun({ text: PLACEHOLDER.preparedFor, size: 20 }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 120 },
      children: [
        new TextRun({ text: 'Support (WhatsApp):  ', bold: true, size: 20 }),
        new TextRun({ text: PLACEHOLDER.support, size: 20 }),
      ],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 400, after: 80 },
      children: [websiteHyperlink(`Visit ${WEBSITE_LABEL}`, 20)],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: 400 },
      children: [
        new TextRun({
          text: 'For shop owners, managers & cashiers',
          size: 18,
          color: MUTED,
          italics: true,
        }),
      ],
    }),
    pageBreak(),
  ];
}

function tocSection() {
  return [
    new Paragraph({
      spacing: { after: 160 },
      children: [new TextRun({ text: 'Table of Contents', bold: true, size: 32, color: PRIMARY })],
    }),
    p('In Microsoft Word: right-click the list → Update Field if page numbers look blank.', {
      muted: true,
      italics: true,
    }),
    new TableOfContents('Table of Contents', {
      hyperlink: true,
      headingStyleRange: '1-2',
    }),
    pageBreak(),
  ];
}

function introHowToUse(productName) {
  return [
    h1('How to Use This Guide'),
    ...overviewBlock({
      what: `This guide explains how to run ${productName} day to day.`,
      why: 'So you and your staff can bill, stock, and close the day without guessing.',
      when: 'Read Getting Started first. Keep Counter Quick Reference near the register.',
    }),
    h2('Who reads what'),
    dataTable(
      ['Role', 'Focus on'],
      [
        ['Owner / admin', 'Invoice Setup, Users, Settings, Reports, Backup, Day Close'],
        ['Cashier', 'POS, Sales reprints, Counter Quick Reference'],
        ['Manager', 'Stock, Purchases (if used), Day Close, key reports'],
      ],
      [0.28, 0.72]
    ),
    h2('Before you start'),
    bullet('Open the desktop icon and sign in with the account your provider gave you.'),
    bullet('Admin sees all menus. Cashiers see only what you allow in Users.'),
    tip('Print the Counter Quick Reference and keep it at the counter.'),
    warn('Do not uninstall the app or delete the data folder without a backup.'),
  ];
}

function sharedBackupAndHelp() {
  return [
    h1('Backup — Protect Your Data'),
    ...overviewBlock({
      what: 'A backup is a copy of your shop data kept outside this PC (USB, disk, or cloud).',
      why: 'If the PC fails, your products, sales, and balances can be lost without a backup.',
      when: 'At least once a week. Also before Windows updates or PC changes.',
    }),
    h2('How to back up'),
    numbered('Fully close the app (also exit from the system tray if shown).'),
    numbered('Settings → Software info → Data folder.'),
    numbered('Copy the whole folder to USB / external disk / cloud.'),
    numbered('Name it with today’s date (example: Payilo-Backup-2026-07-31).'),
    h2('What matters most'),
    dataTable(
      ['File / folder', 'Why'],
      [
        ['pos.db', 'All shop data'],
        ['logos\\', 'Receipt logo'],
        ['license.enc + device-id.json', 'License files for this PC'],
      ],
      [0.4, 0.6]
    ),
    tip('Minimum: copy pos.db. Best: copy the whole data folder.'),
    p('If Windows is reinstalled, contact your provider to restore the backup.'),

    pageBreak(),
    h1('Need Help?'),
    ...overviewBlock({
      what: 'Your local provider helps with day-to-day use. Payilo handles license and product questions.',
      why: 'Calling the right person saves time.',
      when: 'Printer / billing issues → local support. License / renewal → provider or website.',
    }),
    h2('Local support'),
    p(`WhatsApp / phone: ${PLACEHOLDER.support}`),
    bullet('Have a screenshot of the problem ready'),
    bullet('Note the app version (Settings → Software info)'),
    bullet('Keep a recent backup if asked'),
    h2('Developer — Payilo'),
    linkParagraph('Website: '),
    bullet('License renewal and new PC activation go through your provider'),
    bullet('Open About in the app for the same website link'),
    tip('Receipts may show “Powered by Payilo …” — this is fixed branding.'),
  ];
}

function sharedUsersSettingsExpensesAbout() {
  return [
    h1('Users & Permissions'),
    ...overviewBlock({
      what: 'Users controls who can sign in and what each cashier can do.',
      why: 'Staff should sell fast without changing prices or deleting bills unless you allow it.',
      when: 'On go-live, when a new employee joins, or when someone leaves.',
    }),
    bullet('Only admin can open Users.'),
    bullet('Up to 1 admin + 4 cashiers (5 accounts total).'),
    h2('Add a cashier'),
    numbered('Users → Add cashier.'),
    numbered('Enter name, email, password → Save.'),
    numbered('Edit the cashier and tick the pages/actions they may use.'),
    tip('Typical cashier: POS only. Manager: POS + Sales + Day Close + Stock Report.'),
    p('Any user can open Profile (bottom of the menu) to change their own password.'),

    pageBreak(),
    h1('Settings'),
    ...overviewBlock({
      what: 'Settings turns shop modules on/off and sets tax, stock alerts, Manager PIN, and license info.',
      why: 'One place to shape the software for your shop.',
      when: 'Day one, then when you enable credit/purchases or change tax.',
    }),
    h2('Common settings'),
    dataTable(
      ['Setting', 'What it does'],
      [
        ['Enable Customers', 'Credit (udhaar) sales + Customers menu'],
        ['Enable Suppliers / Purchases', 'Stock-in and supplier payables'],
        ['Enable Quotations', 'Price quotes before sale'],
        ['Enable Day Close', 'End-of-day cash check'],
        ['Tax on bills', 'GST/VAT line on receipts'],
        ['Low stock threshold', 'When items show as low'],
        ['Manager PIN', 'Override for sensitive actions'],
      ],
      [0.34, 0.66]
    ),
    h2('License'),
    bullet('Your license is already activated on this PC.'),
    bullet('The app may ask for an online check-in — connect internet and Validate when warned.'),
    bullet('Sales still work offline between check-ins. Renewal is through your provider.'),
    tip('Settings → Software info shows version and opens the data folder for backup.'),

    pageBreak(),
    h1('Expenses'),
    ...overviewBlock({
      what: 'Expenses records shop costs (rent, salary, utilities, etc.).',
      why: 'Profit & Loss is incomplete without costs.',
      when: 'Weekly or monthly when bills are paid.',
    }),
    numbered('Open Expenses.'),
    numbered('Enter date, category, description, amount, and payment method → Save.'),
    tip('The expense list shows when each entry was saved (date and time).'),
    tip('Enter expenses regularly so monthly profit looks real.'),

    pageBreak(),
    h1('About'),
    ...overviewBlock({
      what: 'About shows product info and the Payilo website link.',
      why: 'Handy when you need the official site or feature list.',
      when: 'License questions or when showing the product to a partner.',
    }),
    linkParagraph('Open About in the app, or visit: '),
  ];
}

function sharedReports(editionId) {
  const isPharmacy = editionId === 'pharmacy';
  return [
    h1('Reports'),
    ...overviewBlock({
      what: 'Reports summarise sales, stock, purchases, and profit for a date range.',
      why: 'Owners need clear numbers without Excel every time.',
      when: 'Daily/weekly for Sales & Stock. Monthly for Profit. Anytime for Audit Log.',
    }),
    p('Set the date range → Preview or Print. Cashiers may not see profit reports.'),

    h2('Sales Report'),
    bullet('Sale Summary / Detail / Invoice Wise — bills in the period'),
    bullet('Product Wise — totals by item'),
    bullet('Item History — pick one medicine/item + date range → bill lines'),
    bullet('Day-wise, Collection, Discounts, Sale Returns'),

    h2('Stock Report'),
    ...(isPharmacy
      ? [
          bullet('Shows quantity in **pieces**, pack size, batch, expiry, and status (OK / low / expired).'),
          bullet('Open a line for stock movement history (ledger).'),
          tip('Check Stock Report weekly for near-expiry medicines.'),
        ]
      : [
          bullet('Shows quantity in pieces, low-stock status, and prices.'),
          bullet('Open a line for movement history (in / out / adjust).'),
        ]),
    ...screenshot(`${editionId}/stock-report.png`, 'Figure — Stock Report'),

    h2('Other reports'),
    bullet('Purchase Report — when Purchases are enabled'),
    bullet('Profit & Loss — sales vs cost vs expenses (enter expenses first)'),
    bullet(
      isPharmacy
        ? 'Item Profit — profit per medicine (tablet-equivalent where needed)'
        : 'Item Profit — profit and margin % per product'
    ),
    bullet('Audit Log — who changed what (admin). Does not replace a backup.'),
  ];
}

function sharedDayCloseSalesQuotationsStock(editionId) {
  return [
    h1('Sales History & Returns'),
    ...overviewBlock({
      what: 'Sales is the list of every saved bill. Returns reverse a past sale.',
      why: 'Customers ask for reprints and returns — keep them in the system, not a notebook.',
      when: 'Anytime you need an old bill, reprint, or return.',
    }),
    h2('Find & reprint a bill'),
    numbered('Open Sales.'),
    numbered('Search by bill number, date, or customer.'),
    numbered('Open the bill → Reprint (stock is not reduced again).'),
    ...screenshot(`${editionId}/sales.png`, 'Figure — Sales history'),
    tip('List totals and the summary cards show amounts without Rs. Printed receipts still use your currency. Bill date includes time.'),
    h2('Return items'),
    numbered('Start a return from the bill (or Returns).'),
    numbered('Select items and quantities → Confirm.'),
    tip('Always return against the original bill so stock and payment stay correct.'),

    pageBreak(),
    h1('Day Close'),
    ...overviewBlock({
      what: 'Day Close matches system cash to the cash in your drawer, then locks the day.',
      why: 'Catches short/over cash early and gives a closing report.',
      when: 'Every evening after the last sale.',
    }),
    numbered('Open Day Close → select today’s date if needed.'),
    numbered('Check expected cash from today’s sales.'),
    numbered('Count drawer cash → enter Actual cash.'),
    numbered('Note any short/over → Close day → print the report.'),
    tip('Closing history shows the exact date and time the day was closed.'),
    warn('Only admin (or a cashier with day-close permission) should close the day.'),
    tip('Close at the same time each evening when possible.'),

    pageBreak(),
    h1('Quotations'),
    ...overviewBlock({
      what: 'A quotation is a price offer. Stock does not change until you convert it to a sale.',
      why: 'Useful for hospitals, clinics, or large orders.',
      when: 'Create when asked for a quote. Convert when the customer confirms. Enable in Settings if hidden.',
    }),
    numbered('Quotations → New quote → add items → Save.'),
    numbered('Print or share the quote.'),
    numbered('When confirmed → Convert to sale → choose payment.'),
    tip('Quote list totals show amounts without Rs. Quote date includes time.'),
    tip('Credit conversion needs a customer on the quote.'),

    pageBreak(),
    h1('Stock Adjust'),
    ...overviewBlock({
      what: 'Stock Adjust changes on-hand quantity in **pieces** without a sale or purchase (with a reason).',
      why: 'Damage, loss, counting errors, found stock, or opening balance must stay recorded.',
      when: 'After stock count, damage, opening stock (if not using Purchases), or expiry write-off.',
    }),
    numbered('Stock Adjust → select item (and batch if used).'),
    numbered('Choose reason (Damage, Lost, Opening, Adjustment, Other…).'),
    numbered('Enter the on-shelf quantity in pieces and a short note → Save.'),
    tip('Prefer Purchases for supplier stock-in. Use Opening only for starting balances or corrections.'),
    tip('Always write a clear reason — adjustments show in stock history and Audit Log.'),
  ];
}

function retailInvoiceAndPosAndProducts() {
  const id = 'retail';
  return [
    h1('Getting Started'),
    ...overviewBlock({
      what: 'First login and the checklist before live billing.',
      why: 'Without Invoice Setup and products, receipts and POS search fail when customers wait.',
      when: 'Right after your provider hands over the PC.',
    }),
    p('Double-click the desktop icon and sign in with the account your provider created.'),
    h2('Sign in'),
    numbered('Enter email and password → Sign In.'),
    numbered('You land on POS (or your default home page).'),
    ...screenshot(`${id}/login.png`, 'Figure — Sign-in'),
    h2('First-day checklist'),
    dataTable(
      ['#', 'Task', 'Where'],
      [
        ['1', 'Shop name, logo, paper width', 'Settings → Invoice Setup'],
        ['2', 'Test print receipt', 'Invoice Setup'],
        ['3', 'Add product catalog (or CSV Import)', 'Products'],
        ['4', 'Stock-in via Purchases (or Opening adjust)', 'Purchases / Stock Adjust'],
        ['5', 'Make a test sale', 'POS → F9'],
        ['6', 'Add cashiers if needed', 'Users'],
        ['7', 'Set a backup routine', 'Settings → Software info'],
      ],
      [0.08, 0.52, 0.4]
    ),
    h2('Menu groups'),
    bullet('Sales — POS, Sales, Day Close'),
    bullet('Masters — Customers, Suppliers, Purchases, Products, Quotations, Stock Adjust'),
    bullet('Reports — Sales, Stock, Purchase, Profit, Audit'),
    bullet('System — Expenses, Users, Settings, Invoice Setup, About'),
    tip('Some menus hide if turned off in Settings or blocked for the cashier.'),

    pageBreak(),
    h1('POS — Daily Billing'),
    ...overviewBlock({
      what: 'POS is the counter screen: search/scan, cart, payment, hold, and save.',
      why: 'Almost every sale is done here.',
      when: 'Every sale during shop hours.',
    }),
    h2('Screen'),
    bullet('Search — name, SKU, or barcode (scanner works here)'),
    bullet('Cart — items, qty, rate, amount'),
    bullet('Payment — method, cash received, change, Save Bill'),
    ...screenshot(`${id}/pos.png`, 'Figure — POS'),

    h2('Make a sale'),
    numbered('F2 → scan or type item → Enter.'),
    numbered('Set quantity. Add more items the same way.'),
    numbered('Optional: F7 to select a customer (required for Credit).'),
    numbered('Choose payment. For Cash, enter amount received.'),
    numbered('F9 Save Bill → confirm. Receipt prints if printer is set.'),
    tip('Wrong line? Select it → Del. Fresh cart? F8.'),

    h2('Payment methods'),
    dataTable(
      ['Method', 'Notes'],
      [
        ['Cash', 'Enter received amount; change shows'],
        ['Card / Bank / Cheque', 'No change calculation'],
        ['JazzCash / EasyPaisa', 'Confirm on phone before saving'],
        ['Credit', 'Must select a customer (F7) — not Walk-in'],
      ],
      [0.28, 0.72]
    ),
    warn('Credit needs a registered customer. Walk-in credit is blocked.'),

    h2('Hold, reprint, shortcuts'),
    bullet('F5 Hold / F6 Recall — customer steps away mid-bill'),
    bullet('F10 — reprint last bill (stock not reduced again)'),
    bullet('Older bills — open Sales → find bill → reprint'),
    dataTable(
      ['Key', 'Action'],
      [
        ['F2', 'Search'],
        ['F3', 'New customer'],
        ['F5 / F6', 'Hold / Recall'],
        ['F7', 'Customer'],
        ['F8', 'Clear bill'],
        ['F9', 'Save bill'],
        ['F10', 'Reprint last'],
        ['Ctrl+D', 'Duplicate last bill'],
        ['Del', 'Remove line'],
      ],
      [0.28, 0.72]
    ),

    pageBreak(),
    h1('Products'),
    ...overviewBlock({
      what: 'Products is your **item catalog** — names, barcodes, and prices (not stock entry).',
      why: 'POS can only sell items that exist here. Stock comes from Purchases (or Stock Adjust → Opening).',
      when: 'New shop setup (CSV Import), new local items, or price changes.',
    }),
    ...screenshot(`${id}/products.png`, 'Figure — Products'),
    h2('Add an item'),
    bullet('Required: Name, SKU / item code, selling price'),
    bullet('Recommended: Barcode, category, cost price, reorder level'),
    bullet('Stock is **not** entered here — use Purchases after the catalog exists'),
    tip('Use clear categories (e.g. Grocery, Dairy) so reports stay useful.'),
    h2('Import / Price List / Labels'),
    bullet('Import — download sample CSV → fill catalog fields in Excel → upload (no stock column)'),
    bullet('After import — Purchases (or Stock Adjust → Opening) for on-hand qty'),
    bullet('Price List — view/print rates; update if allowed'),
    bullet('Labels — print barcode stickers'),
    p('Optional batch/expiry can be turned on in Settings if your shop needs it — enter batch dates on Purchase stock-in or Stock Adjust.'),

    pageBreak(),
    h1('Customers & Credit'),
    ...overviewBlock({
      what: 'Customers stores buyers and udhaar (credit) balances.',
      why: 'Credit sales need a named account and a clear ledger.',
      when: 'When a buyer pays later, or for regular customers.',
    }),
    numbered('Customers → Add → name (required), phone, credit limit / opening balance if any → Save.'),
    numbered('At POS: F7 → select customer → payment Credit → F9.'),
    numbered('Open the customer Account to see ledger and record payments.'),
    tip('Credit limit (if set) blocks credit sales that would exceed the customer’s limit.'),
    tip('Last sale and the account statement show date and time so same-day entries stay in order.'),
    tip('Use Aging overview to see who is overdue.'),

    pageBreak(),
    h1('Suppliers & Purchases'),
    ...overviewBlock({
      what: 'Suppliers hold distributors. Purchases are how stock comes into the shop.',
      why: 'Buying without a purchase entry makes stock and payables wrong.',
      when: 'Whenever stock arrives, and when you pay suppliers.',
    }),
    h2('Suppliers'),
    numbered('Add supplier name, phone, company.'),
    numbered('Open Payments to record what you paid them.'),
    tip('Last purchase and supplier statements show date and time.'),
    h2('Purchases'),
    numbered('Purchases → New → select supplier → add items (packs + optional loose pieces) at cost → Save.'),
    numbered('Stock increases in **pieces**. Optional: mark a line **FOC** for free/bonus stock (amount 0).'),
    numbered('Enter supplier invoice # when useful for matching paper bills.'),
    tip('Use Purchase Orders when you order stock in advance, then receive against the order. Use purchase returns when goods go back to the supplier.'),

    ...invoiceSetupChapter(id, false),
  ];
}

function invoiceSetupChapter(id, isPharmacy) {
  return [
    pageBreak(),
    h1('Invoice Setup'),
    ...overviewBlock({
      what: isPharmacy
        ? 'Invoice Setup controls pharmacy name, logo, thermal receipts, A4 invoices, and the printer.'
        : 'Invoice Setup sets shop name, logo, thermal receipts, A4 invoices, printer, and drawer.',
      why: isPharmacy
        ? 'Receipts and invoices can show batch and expiry — wrong paper width cuts them off.'
        : 'The receipt is your shop’s face — wrong width looks bad at the counter.',
      when: 'Before first live sale, and after changing printer or branding.',
    }),
    p(
      'Open Invoice Setup from Settings. Two tabs: Receipt and A4 Invoice. Table reports print from each report screen, not from this page.'
    ),
    ...screenshot(`${id}/invoice-setup.png`, 'Figure — Invoice Setup'),
    h2('Letterhead'),
    bullet('Shop name, address, phone, email, and logo'),
    bullet('One footer for both thermal receipts and A4 invoices'),
    h2('Receipt (thermal)'),
    bullet(
      isPharmacy
        ? 'Paper width: 80mm recommended (batch lines need space); 58mm also works'
        : 'Paper width: 80mm (most shops) or 58mm — must match your roll'
    ),
    bullet(
      'Show on receipt: Logo, Address, Phone, Email, Customer name, Cashier / salesman, Payment details, Batch & expiry'
    ),
    bullet('Preview updates as you type — test print before go-live'),
    h2('A4 Invoice'),
    bullet('Document title (default SALE INVOICE)'),
    bullet(
      'Show on invoice: Logo, Address, Phone, Email, Customer name, Salesman, Payment details, Batch & expiry'
    ),
    bullet('Print A4 invoices from Sales — same branding as the receipt'),
    h2('Printer (desktop)'),
    bullet('Select the Windows thermal printer'),
    bullet('Cash drawer: enable open-on-sale if wired to the printer kick port'),
    warn('Wrong paper width cuts text or leaves huge empty margins.'),
    h2('Hardware quick check'),
    numbered('Windows printer driver → Windows test page OK.'),
    numbered('Select that printer in Invoice Setup → test receipt.'),
    numbered(
      isPharmacy
        ? 'Test print — confirm batch and expiry are fully visible.'
        : 'Scanner should type into Notepad + Enter, then use in POS search.'
    ),
    ...(isPharmacy
      ? [
          numbered('Scanner: keyboard-wedge into POS search.'),
          numbered('Cash drawer on printer kick port; enable open-on-sale if available.'),
        ]
      : []),
  ];
}

function pharmacyInvoiceAndPosAndProducts() {
  const id = 'pharmacy';
  return [
    h1('Getting Started'),
    ...overviewBlock({
      what: 'First login and day-one checklist for medicine billing.',
      why: 'Without Manager PIN, products with batch/expiry, and a test receipt, the first rush will stall.',
      when: 'Right after handover — before the first customer.',
    }),
    p('Double-click the desktop icon and sign in with the credentials your provider gave you.'),
    h2('Sign in'),
    numbered('Enter email and password → Sign In.'),
    ...screenshot(`${id}/login.png`, 'Figure — Sign-in'),
    h2('First-day checklist'),
    dataTable(
      ['#', 'Task', 'Where'],
      [
        ['1', 'Pharmacy name, logo, receipt layout', 'Invoice Setup'],
        ['2', 'Test receipt shows batch & expiry', 'Invoice Setup'],
        ['3', 'Set Manager PIN', 'Settings'],
        ['4', 'Import / add medicine catalog', 'Products'],
        ['5', 'Stock-in with batch + expiry', 'Purchases'],
        ['6', 'Test piece sale (qty in pieces)', 'POS'],
        ['7', 'Test Ctrl+G generic search', 'POS'],
        ['8', 'Add cashiers if needed', 'Users'],
      ],
      [0.08, 0.52, 0.4]
    ),
    warn(
      'Customers, Suppliers and Purchases start OFF. Turn them on in Settings only if you need udhaar or purchase entry.'
    ),
    h2('Menu groups'),
    bullet('Sales — POS, Sales, Day Close'),
    bullet('Masters — Products, Stock Adjust, Quotations (+ Customers / Suppliers / Purchases if enabled)'),
    bullet('Reports — Sales, Stock, Purchase, Profit, Audit'),
    bullet('System — Expenses, Users, Settings, Invoice Setup, About'),

    pageBreak(),
    h1('POS — Pharmacy Sale'),
    ...overviewBlock({
      what: 'POS bills medicines with batch and expiry. Quantity is always in **pieces**.',
      why: 'Almost every sale is recorded here — correct batch and piece qty keep stock honest.',
      when: 'Every customer sale during shop hours.',
    }),
    ...screenshot(`${id}/pos.png`, 'Figure — Pharmacy POS'),
    h2('Make a sale'),
    numbered('F2 → scan or type brand → Enter.'),
    numbered('Pick batch / expiry if more than one exists.'),
    numbered('Enter quantity in **pieces** (e.g. 1 pack of 10 → qty 10).'),
    numbered('Choose payment → for Cash enter amount received.'),
    numbered('F9 Save Bill → confirm. Receipt shows batch and expiry.'),

    h2('Pieces & pack size'),
    dataTable(
      ['Concept', 'Meaning'],
      [
        ['Pieces per pack', 'Set on the medicine in Products (e.g. 10). Used for Purchase packs and labels.'],
        ['POS quantity', 'Always pieces — no Pack / Loose toggle on the counter'],
        ['Purchase', 'Enter packs + optional loose pieces; stock stored as pieces'],
      ],
      [0.28, 0.72]
    ),
    tip('Example: pack of 10 at Rs 100 → selling one tablet is qty 1 at Rs 10 (rate follows pack MRP / pieces).'),

    h2('Search & expiry'),
    bullet('Brand — type or scan in search'),
    bullet('Generic / salt — Ctrl+G, then type (e.g. Paracetamol)'),
    bullet('Expired stock is blocked. Near-expiry shows a warning (default 60 days).'),
    warn('Do not sell expired medicines. Write them off with Stock Adjust → Expired disposal.'),

    h2('Payment & shortcuts'),
    dataTable(
      ['Method', 'Notes'],
      [
        ['Cash', 'Enter received; change calculated'],
        ['Card / Bank / Cheque', 'No change'],
        ['JazzCash / EasyPaisa', 'Confirm before saving'],
        ['Credit', 'Needs Customers enabled + customer on bill'],
      ],
      [0.3, 0.7]
    ),
    dataTable(
      ['Key', 'Action'],
      [
        ['F2', 'Search'],
        ['Ctrl+G', 'Generic search'],
        ['F5 / F6', 'Hold / Recall'],
        ['F8', 'Clear'],
        ['F9', 'Save'],
        ['F10', 'Reprint last'],
        ['Ctrl+Shift+D', 'Duplicate line'],
        ['Del', 'Remove line'],
      ],
      [0.28, 0.72]
    ),

    pageBreak(),
    h1('Products — Medicine Catalog'),
    ...overviewBlock({
      what: 'Products is the medicine **catalog** — brand, generic, pieces per pack, and prices. Not stock entry.',
      why: 'POS only sells what exists here. Batch/expiry and quantity come from Purchases (or Stock Adjust).',
      when: 'New shop CSV import, new local medicines, or price changes.',
    }),
    ...screenshot(`${id}/products.png`, 'Figure — Products'),
    h2('Add a medicine'),
    dataTable(
      ['Field', 'Purpose'],
      [
        ['Name', 'Brand on receipt'],
        ['Generic name', 'Salt — used with Ctrl+G'],
        ['SKU / barcode', 'Codes and scanner'],
        ['Pieces per pack', 'How many pieces in one purchase pack (e.g. 10)'],
        ['Selling / cost price', 'Usually per pack MRP / trade'],
        ['Reorder level', 'Low-stock alert (packs for pack items)'],
      ],
      [0.32, 0.68]
    ),
    tip('Do not enter opening stock on Products. After the catalog is ready, stock-in via Purchases with batch + expiry.'),
    bullet('Master — daily add/edit catalog'),
    bullet('Import — pharmacy CSV (catalog fields only; no stock column)'),
    bullet('Labels — barcode stickers'),
    bullet('Quick New on POS — add a missing local item during a sale'),

    pageBreak(),
    h1('Optional: Customers, Suppliers & Purchases'),
    ...overviewBlock({
      what: 'Optional modules for credit, distributors, and purchase bills. They start OFF.',
      why: 'Many counters only need POS + products. Turn these on when you need them — medical stores usually enable Purchases for stock-in.',
      when: 'When you start udhaar or want purchase bills inside the software.',
    }),
    numbered('Settings → turn on Customers / Suppliers / Purchases → Save.'),
    h2('If enabled'),
    bullet('Customers — add account (+ optional credit limit) → F7 at POS → Credit → ledger for payments'),
    bullet('Suppliers — distributor list + payables'),
    bullet('Purchases — stock-in with packs/loose, batch/expiry, FOC bonus lines → stock increases in pieces'),

    ...invoiceSetupChapter(id, true),
  ];
}

function counterCardChapter(isPharmacy) {
  return [
    pageBreak(),
    h1('Counter Quick Reference'),
    ...overviewBlock({
      what: 'Short daily steps and keyboard shortcuts for the counter.',
      why: 'New cashiers learn faster with a printed card than opening this full book.',
      when: 'Print once and keep beside the monitor.',
    }),
    h2(isPharmacy ? 'Daily pharmacy sale' : 'Daily sale'),
    ...(isPharmacy
      ? [
          numbered('Search / scan medicine → Enter.'),
          numbered('Pick batch / expiry if asked.'),
          numbered('Enter quantity in **pieces** → Payment → F9 Save → give receipt.'),
        ]
      : [
          numbered('Scan / search item → Enter.'),
          numbered('Add all items.'),
          numbered('F7 customer if credit sale.'),
          numbered('Payment → F9 Save → give receipt.'),
        ]),
    h2('Shortcut card'),
    dataTable(
      ['Key', 'Action'],
      isPharmacy
        ? [
            ['F2', 'Search'],
            ['Ctrl+G', 'Generic search'],
            ['F5 / F6', 'Hold / Recall'],
            ['F8', 'Clear'],
            ['F9', 'Save'],
            ['F10', 'Reprint'],
            ['Ctrl+Shift+D', 'Duplicate line'],
          ]
        : [
            ['F2', 'Search'],
            ['F3', 'New customer'],
            ['F5 / F6', 'Hold / Recall'],
            ['F7', 'Customer'],
            ['F8', 'Clear'],
            ['F9', 'Save'],
            ['F10', 'Reprint'],
          ],
      [0.28, 0.72]
    ),
    tip('Older reprints: open Sales → find bill → reprint.'),
  ];
}

function numberingConfig() {
  return {
    config: [
      {
        reference: 'bullets',
        levels: [
          {
            level: 0,
            format: LevelFormat.BULLET,
            text: '•',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 420, hanging: 240 } } },
          },
        ],
      },
      {
        reference: 'steps',
        levels: [
          {
            level: 0,
            format: LevelFormat.DECIMAL,
            text: '%1.',
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 420, hanging: 240 } } },
          },
        ],
      },
    ],
  };
}

/**
 * Build a faded PNG watermark from PayiloLogo_1.png.
 * Word/PDF often ignore PNG alpha — so fade is baked into RGB (30% logo + 70% white).
 * Black background becomes fully transparent. No rotation.
 */
async function prepareWatermarkPng() {
  if (!fs.existsSync(LOGO_SRC)) {
    throw new Error(`Watermark logo missing: ${LOGO_SRC}`);
  }

  const { data, info } = await sharp(LOGO_SRC).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixels = Buffer.from(data);
  const t = WM_OPACITY; // 0.30 → light watermark look
  const inv = 1 - t;

  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i];
    const g = pixels[i + 1];
    const b = pixels[i + 2];
    const a = pixels[i + 3];

    // Near-black canvas → transparent
    if (a < 8 || (r < 28 && g < 28 && b < 28)) {
      pixels[i] = 255;
      pixels[i + 1] = 255;
      pixels[i + 2] = 255;
      pixels[i + 3] = 0;
      continue;
    }

    // Bake 30% strength into color (works even if Word strips alpha)
    pixels[i] = Math.round(r * t + 255 * inv);
    pixels[i + 1] = Math.round(g * t + 255 * inv);
    pixels[i + 2] = Math.round(b * t + 255 * inv);
    // Soft edge: keep some alpha so anti-aliasing stays clean
    pixels[i + 3] = Math.round(a * Math.min(1, t + 0.55));
  }

  // Upscale for print; Word displays at WM_W × WM_H, upright (no rotation)
  return sharp(pixels, {
    raw: { width: info.width, height: info.height, channels: 4 },
  })
    .resize(Math.round(info.width * 3), Math.round(info.height * 3), { kernel: 'lanczos3' })
    .png()
    .toBuffer();
}

function watermarkHeader(watermarkPng) {
  return new Header({
    children: [
      new Paragraph({
        children: [
          new ImageRun({
            type: 'png',
            data: watermarkPng,
            transformation: { width: WM_W, height: WM_H, rotation: 0 },
            floating: {
              behindDocument: true,
              allowOverlap: true,
              lockAnchor: true,
              zIndex: -1,
              horizontalPosition: {
                relative: HorizontalPositionRelativeFrom.PAGE,
                align: HorizontalPositionAlign.CENTER,
              },
              verticalPosition: {
                relative: VerticalPositionRelativeFrom.PAGE,
                align: VerticalPositionAlign.CENTER,
              },
              wrap: { type: TextWrappingType.NONE },
            },
            altText: {
              title: 'Payilo watermark',
              description: 'Payilo logo watermark, centered, 30% strength',
              name: 'payilo-watermark',
            },
          }),
        ],
      }),
    ],
  });
}

/**
 * Header: centered Payilo watermark (behind text).
 * Footer: Product vX · User Guide | Page X of Y | Visit site (clickable)
 */
function sectionProps(productName, watermarkPng) {
  const cols = [Math.floor(PAGE_W * 0.42), Math.floor(PAGE_W * 0.26), 0];
  cols[2] = PAGE_W - cols[0] - cols[1];

  const footBorder = {
    top: { style: BorderStyle.SINGLE, size: 6, color: BORDER, space: 4 },
    bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  };

  function footCell(children, width, align) {
    return new TableCell({
      borders: footBorder,
      width: { size: width, type: WidthType.DXA },
      children: [
        new Paragraph({
          alignment: align,
          children,
        }),
      ],
    });
  }

  const leftLabel = `${productName} v${PLACEHOLDER.version} · User Guide`;

  return {
    properties: {
      page: {
        margin: { top: 720, bottom: 860, left: 720, right: 720 },
      },
    },
    headers: {
      default: watermarkHeader(watermarkPng),
    },
    footers: {
      default: new Footer({
        children: [
          new Table({
            width: { size: PAGE_W, type: WidthType.DXA },
            columnWidths: cols,
            layout: TableLayoutType.FIXED,
            rows: [
              new TableRow({
                children: [
                  footCell(
                    [new TextRun({ text: leftLabel, size: 14, color: MUTED })],
                    cols[0],
                    AlignmentType.LEFT
                  ),
                  footCell(
                    [
                      new TextRun({ text: 'Page ', size: 14, color: MUTED }),
                      new TextRun({ children: [PageNumber.CURRENT], size: 14, color: MUTED }),
                      new TextRun({ text: ' of ', size: 14, color: MUTED }),
                      new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 14, color: MUTED }),
                    ],
                    cols[1],
                    AlignmentType.CENTER
                  ),
                  footCell([websiteHyperlink(`Visit ${WEBSITE_LABEL}`, 14)], cols[2], AlignmentType.RIGHT),
                ],
              }),
            ],
          }),
        ],
      }),
    },
  };
}

function baseStyles() {
  return {
    default: { document: { styles: [{ id: 'Normal', name: 'Normal', run: { font: 'Calibri', size: 20 } }] } },
    paragraphStyles: [
      {
        id: 'Heading1',
        name: 'Heading 1',
        basedOn: 'Normal',
        next: 'Normal',
        quickStyle: true,
        paragraph: { spacing: { before: 360, after: 140 }, outlineLevel: 0 },
        run: { font: 'Calibri', size: 32, bold: true, color: PRIMARY },
      },
      {
        id: 'Heading2',
        name: 'Heading 2',
        basedOn: 'Normal',
        next: 'Normal',
        quickStyle: true,
        paragraph: { spacing: { before: 240, after: 80 }, outlineLevel: 1 },
        run: { font: 'Calibri', size: 26, bold: true, color: '134E4A' },
      },
    ],
  };
}

function buildRetailDoc(watermarkPng) {
  return new Document({
    features: { updateFields: true },
    styles: baseStyles(),
    numbering: numberingConfig(),
    sections: [
      {
        ...sectionProps('Payilo Retail', watermarkPng),
        children: [
          ...coverPage('Payilo Retail', 'Smart billing for every shop'),
          ...tocSection(),
          ...introHowToUse('Payilo Retail'),
          pageBreak(),
          ...retailInvoiceAndPosAndProducts(),
          pageBreak(),
          ...sharedDayCloseSalesQuotationsStock('retail'),
          pageBreak(),
          ...sharedReports('retail'),
          pageBreak(),
          ...sharedUsersSettingsExpensesAbout(),
          ...counterCardChapter(false),
          pageBreak(),
          ...sharedBackupAndHelp(),
        ],
      },
    ],
  });
}

function buildPharmacyDoc(watermarkPng) {
  return new Document({
    features: { updateFields: true },
    styles: baseStyles(),
    numbering: numberingConfig(),
    sections: [
      {
        ...sectionProps('Payilo Pharmacy', watermarkPng),
        children: [
          ...coverPage('Payilo Pharmacy', 'Smart billing for medical stores'),
          ...tocSection(),
          ...introHowToUse('Payilo Pharmacy'),
          pageBreak(),
          ...pharmacyInvoiceAndPosAndProducts(),
          pageBreak(),
          ...sharedDayCloseSalesQuotationsStock('pharmacy'),
          pageBreak(),
          ...sharedReports('pharmacy'),
          pageBreak(),
          ...sharedUsersSettingsExpensesAbout(),
          ...counterCardChapter(true),
          pageBreak(),
          ...sharedBackupAndHelp(),
        ],
      },
    ],
  });
}

async function writeDoc(doc, outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outPath, buffer);
  console.log(`Wrote ${path.relative(root, outPath)} (${(buffer.length / 1024).toFixed(0)} KB)`);
}

async function main() {
  if (process.argv.includes('--screenshots')) {
    console.log('Capturing screenshots…');
    const r = spawnSync(process.execPath, [path.join(__dirname, 'capture-doc-screenshots.mjs')], {
      cwd: root,
      stdio: 'inherit',
    });
    if (r.status !== 0) process.exit(r.status || 1);
  }

  const watermarkPng = await prepareWatermarkPng();
  console.log(`Watermark ready from public/PayiloLogo_1.png (${WM_OPACITY * 100}% opacity, centered)`);

  await writeDoc(
    buildRetailDoc(watermarkPng),
    path.join(root, 'docs/customer/payilo-retail/Payilo-Retail-Guide.docx')
  );
  await writeDoc(
    buildPharmacyDoc(watermarkPng),
    path.join(root, 'docs/customer/payilo-pharmacy/Payilo-Pharmacy-Guide.docx')
  );

  console.log(
    '\nOpen in Microsoft Word → if TOC page numbers show as “?” or blank, right-click TOC → Update Field → Update entire table.\nSave As PDF — footer “Visit payilo.vercel.app” stays clickable.'
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
