import { DEFAULT_TIMEZONE } from '@/lib/shopLocale';

/** Canonical Pascal-hyphen stems for Save-as-PDF filenames. */
export const PRINT_FILE_STEMS = {
  saleReceipt: 'Sale-Receipt',
  saleInvoice: 'Sale-Invoice',
  salesReport: 'Sales-Report',
  dayCloseReport: 'DayClose-Report',
  shelfLabels: 'Shelf-Labels',
  paymentVoucher: 'Payment-Voucher',
  receiptVoucher: 'Receipt-Voucher',
} as const;

/** Human report titles → Pascal file stems (table / preview reports). */
const TITLE_STEM_OVERRIDES: Record<string, string> = {
  'profit & loss': 'Profit-Loss',
  'profit loss': 'Profit-Loss',
  'item profit': 'Item-Profit',
  'expense register': 'Expense-Register',
  'audit report': 'Audit-Report',
  'audit log': 'Audit-Log',
  'stock report': 'Stock-Report',
  'available stock report': 'Available-Stock',
  'short stock report': 'Short-Stock',
  'out of stock report': 'Out-of-Stock',
  'expired stock report': 'Expired-Stock',
  'missing expiry report': 'Missing-Expiry',
  'stock ledger': 'Stock-Ledger',
  'purchase report': 'Purchase-Report',
  'purchase returns report': 'Purchase-Returns',
  'purchase restock suggestions': 'Restock-Suggestions',
  'sale returns report': 'Sale-Returns-Report',
  'sale vs purchase': 'Sale-Vs-Purchase',
  'credit statement': 'Credit-Statement',
  'payable statement': 'Payable-Statement',
  'aging overview': 'Aging-Overview',
  'aging receivables': 'Aging-Overview',
  'receivables aging': 'Aging-Overview',
  'daily sheet': PRINT_FILE_STEMS.dayCloseReport,
  'day close': PRINT_FILE_STEMS.dayCloseReport,
  'shelf labels': PRINT_FILE_STEMS.shelfLabels,
  labels: PRINT_FILE_STEMS.shelfLabels,
  quotation: 'Quotation',
  'purchase bill': 'Purchase-Bill',
  'payment voucher': PRINT_FILE_STEMS.paymentVoucher,
  'receipt voucher': PRINT_FILE_STEMS.receiptVoucher,
  'sales report': PRINT_FILE_STEMS.salesReport,
};

function shopStampParts(
  timeZone: string,
  at: Date = new Date()
): { datePart: string; timePart: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(at);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value || '00';

  const day = get('day');
  const month = get('month');
  const year = get('year');
  const hour = get('hour').replace(/^24$/, '00');
  const minute = get('minute');

  return {
    datePart: `${day}-${month}-${year}`,
    timePart: `${hour}${minute}`,
  };
}

/** Strip characters unsafe in Windows filenames. */
function sanitizePrintFilePart(raw: string, fallback = 'Doc'): string {
  const cleaned = String(raw || '')
    .trim()
    // eslint-disable-next-line no-control-regex -- strip C0 controls unsafe in filenames
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || fallback;
}

/** Convert a human report title to Pascal-hyphen stem. */
function humanTitleToFileStem(title: string): string {
  const key = String(title || '')
    .trim()
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (TITLE_STEM_OVERRIDES[key]) return TITLE_STEM_OVERRIDES[key];

  const words = String(title || '')
    .replace(/&/g, ' ')
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);
  if (!words.length) return 'Report';
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('-');
}

/**
 * Save-as-PDF friendly title:
 * `Sale-Invoice_INV-000042_31-07-26_1154`
 */
export function buildPrintFileTitle(
  stem: string,
  opts?: {
    id?: string | null;
    timezone?: string;
    at?: Date;
  }
): string {
  const { datePart, timePart } = shopStampParts(opts?.timezone || DEFAULT_TIMEZONE, opts?.at);
  const parts = [sanitizePrintFilePart(stem, 'Report')];
  const id = opts?.id != null ? String(opts.id).trim() : '';
  if (id) parts.push(sanitizePrintFilePart(id, 'ID'));
  parts.push(datePart, timePart);
  return parts.join('_');
}

const PRINT_STAMP_RE = /_\d{2}-\d{2}-\d{2}_\d{4}$/;

/** True when title is already `Stem_DD-MM-YY_HHMM` (optionally with an id segment). */
function isPrintFileTitle(title: string): boolean {
  return PRINT_STAMP_RE.test(String(title || '').trim());
}

/** Apply the Save-as-PDF naming rule unless the title is already stamped. */
export function ensurePrintFileTitle(
  raw: string,
  opts?: { fileStem?: string; id?: string | null; timezone?: string; at?: Date }
): string {
  const title = String(raw || '').trim() || 'Report';
  if (isPrintFileTitle(title)) return title;
  return buildPrintFileTitle(opts?.fileStem || humanTitleToFileStem(title), {
    id: opts?.id,
    timezone: opts?.timezone,
    at: opts?.at,
  });
}

/** Read `<title>` from print HTML (after entity decode). */
export function titleFromPrintHtml(html: string, fallback = 'Print'): string {
  const m = String(html || '').match(/<title>([^<]*)<\/title>/i);
  if (!m?.[1]) return fallback;
  return m[1]
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim() || fallback;
}
