import { fetchAPI, getAuthHeaders } from '@/lib/api/client';
import type { PrintPageOrientation } from '@/lib/print';
import { ensurePrintFileTitle } from '@/lib/print/printFileTitle';
import type {
  SimpleA4TableOpts,
  SimpleReportColumn,
  SimpleReportSection,
} from '@/lib/print/tableReport';
import { getEditionReceiptLine } from '@/lib/branding';

export type ReportColumnKind = 'text' | 'number' | 'date' | 'serial';

export type JsreportColumn = {
  key: string;
  label: string;
  align?: 'left' | 'right' | 'center';
  /** Hint for backend column layout (optional — inferred from key/align when omitted). */
  kind?: ReportColumnKind;
  /** Force content-width column. */
  hug?: boolean;
  /** Print emphasis — Short Stock “Required”, etc. */
  emphasis?: 'danger';
};

export type JsreportKpi = {
  label: string;
  value: string;
  hint?: string;
};

export type JsreportSection = {
  title: string;
  titleLead?: string;
  titleRest?: string;
  columns: JsreportColumn[];
  rows: Record<string, string | number>[];
  totalsRow?: Record<string, string | number>;
  totalsRows?: Record<string, string | number>[];
};

export type JsreportTablePayload = {
  title: string;
  period?: string;
  subtitle?: string;
  /** Applied filter names only, e.g. "Payment, Customer". */
  filters?: string;
  shopName: string;
  shopAddress?: string | null;
  shopPhone?: string | null;
  logoUrl?: string | null;
  promo?: string;
  /** Compact print timestamp in the document header (Crystal-style). */
  printedAt?: string;
  tableTitle?: string;
  footerNote?: string;
  columns: JsreportColumn[];
  rows: Record<string, string | number>[];
  totalsRow?: Record<string, string | number>;
  totalsRows?: Record<string, string | number>[];
  kpis?: JsreportKpi[];
  sections?: JsreportSection[];
  /** Save-as-PDF `<title>` — `Audit-Log_12-08-26_1626`. */
  fileTitle?: string;
  fileStem?: string;
  fileId?: string;
  timezone?: string;
};

function mapColumns(columns: SimpleReportColumn[]): JsreportColumn[] {
  return columns.map((c) => ({
    key: c.key,
    label: c.label,
    align: c.align,
    ...(c.hug ? { hug: true } : {}),
    ...(c.emphasis ? { emphasis: c.emphasis } : {}),
  }));
}

function mapSection(section: SimpleReportSection): JsreportSection {
  return {
    title: section.title,
    titleLead: section.titleLead,
    titleRest: section.titleRest,
    columns: mapColumns(section.columns),
    rows: section.rows,
    totalsRow: section.totalsRow,
    totalsRows: section.totalsRows,
  };
}

/** Build jsreport payload from report studio options. Column layout runs on the server. */
export function buildReportPayload(opts: SimpleA4TableOpts): JsreportTablePayload {
  return {
    title: opts.title,
    period: opts.period,
    subtitle: opts.subtitle,
    filters: opts.filters,
    shopName: opts.shopName || 'Shop',
    shopAddress: opts.shopAddress,
    shopPhone: opts.shopPhone,
    logoUrl: opts.logoUrl,
    promo: getEditionReceiptLine(opts.edition),
    printedAt: opts.printedAt === false || opts.printedAt == null ? undefined : opts.printedAt,
    tableTitle: opts.tableTitle,
    footerNote: opts.footerNote,
    columns: mapColumns(opts.columns),
    rows: opts.rows,
    totalsRow: opts.totalsRow,
    totalsRows: opts.totalsRows,
    kpis: opts.kpis,
    sections: opts.sections?.map(mapSection),
    fileStem: opts.fileStem,
    fileId: opts.fileId,
    timezone: opts.timezone,
  };
}

function withPrintFileTitle(data: JsreportTablePayload): JsreportTablePayload {
  return {
    ...data,
    fileTitle: ensurePrintFileTitle(data.fileTitle || data.title, {
      fileStem: data.fileStem,
      id: data.fileId,
      timezone: data.timezone,
    }),
  };
}

/** @deprecated Use buildReportPayload */
export const simpleA4ToJsreport = buildReportPayload;

export async function renderJsreportHtml(
  data: JsreportTablePayload,
  orientation: PrintPageOrientation = 'portrait'
): Promise<string> {
  const payload = withPrintFileTitle(data);
  const res = (await fetchAPI('/reports/jsreport/render', {
    method: 'POST',
    body: JSON.stringify({
      template: 'table-report',
      recipe: 'html',
      orientation,
      data: payload,
    }),
  })) as { html: string };
  return res.html || '';
}

export async function renderJsreportPdf(
  data: JsreportTablePayload,
  orientation: PrintPageOrientation = 'portrait'
): Promise<Blob> {
  const payload = withPrintFileTitle(data);
  const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
  const response = await fetch(`${API_BASE_URL.replace(/\/$/, '')}/reports/jsreport/render`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getAuthHeaders(),
    },
    body: JSON.stringify({
      template: 'table-report',
      recipe: 'chrome-pdf',
      orientation,
      data: payload,
    }),
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(typeof err?.error === 'string' ? err.error : 'PDF render failed');
  }
  return response.blob();
}
