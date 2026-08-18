import type { SimpleReportColumn } from '@/lib/print/tableReport';
import { getEditionShopFallback } from '@/lib/branding';

const REPORT_SN_KEY = 'sn' as const;
const REPORT_SN_LABEL = 'S.#' as const;
export const REPORT_COLUMN_FILTER_LABEL = 'Columns';

export type ReportSnKey = typeof REPORT_SN_KEY;

export function reportSnColDefEntry(): { key: ReportSnKey; label: string } {
  return { key: REPORT_SN_KEY, label: REPORT_SN_LABEL };
}

export function reportSnColMeta(): {
  key: ReportSnKey;
  label: string;
  align: 'left';
  hug: true;
} {
  return { key: REPORT_SN_KEY, label: REPORT_SN_LABEL, align: 'left', hug: true };
}

/** Visible columns for preview/print — serial first when enabled in the picker. */
export function pickReportColumns<T extends string>(
  meta: {
    key: T;
    label: string;
    align?: 'left' | 'right' | 'center';
    weight?: number;
    hug?: boolean;
    emphasis?: 'danger';
  }[],
  visible: Iterable<T>,
  filter?: (c: { key: T }) => boolean
): SimpleReportColumn[] {
  const show = new Set(visible);
  const cols: SimpleReportColumn[] = [];
  if (show.has(REPORT_SN_KEY as T)) {
    cols.push(reportSnColMeta());
  }
  for (const c of meta) {
    if (c.key === (REPORT_SN_KEY as T)) continue;
    if (!show.has(c.key)) continue;
    if (filter && !filter(c)) continue;
    cols.push({
      key: c.key,
      label: c.label,
      align: c.align,
      ...(typeof c.weight === 'number' ? { weight: c.weight } : {}),
      ...(c.hug === true ? { hug: true } : c.hug === false ? { hug: false } : {}),
      ...(c.emphasis ? { emphasis: c.emphasis } : {}),
    });
  }
  return cols;
}

export function withReportSerial<T extends Record<string, string | number>>(
  rows: T[]
): (T & { sn: number })[] {
  return rows.map((row, i) => ({ sn: i + 1, ...row }));
}

const REPORT_DATE_LABEL = 'Date';
const REPORT_DATETIME_LABEL = 'Date & Time';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Print / A4 — compact DD-MM-YY (date only). */
export function formatReportDate(raw: string | Date | null | undefined): string {
  if (raw == null || raw === '') return '—';
  if (typeof raw === 'string') {
    const m = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}-${m[2]}-${m[1].slice(2)}`;
  }
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return String(raw);
  return `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${String(d.getFullYear()).slice(2)}`;
}

/** Print / A4 — compact DD-MM-YY HH:mm. */
export function formatReportDateTime(raw: string | Date | null | undefined): string {
  if (raw == null || raw === '') return '—';
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) {
    const dm = String(raw).trim().match(/^(\d{2})-(\d{2})-(\d{2,4})(?:\s+(\d{2}):(\d{2}))?/);
    if (dm) {
      const base = `${dm[1]}-${dm[2]}-${dm[3].slice(-2)}`;
      return dm[4] != null ? `${base} ${dm[4]}:${dm[5]}` : base;
    }
    return String(raw);
  }
  return `${formatReportDate(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** Print header period: From 08-08-26 To 13-08-26 */
export function formatReportPeriod(
  from: string | Date | null | undefined,
  to: string | Date | null | undefined
): string {
  return `From ${formatReportDate(from)} To ${formatReportDate(to)}`;
}

/** Print filter line: "Cash · Salesman Kamran · Entered by Ali" */
function joinReportFilterLine(
  parts: Array<string | null | undefined | false>
): string | undefined {
  const bits = parts
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean);
  return bits.length ? bits.join(' · ') : undefined;
}

/** Applied filters — "Payment Cash, Customer Ahmed" (print adds "Filters:"). */
export function reportAppliedFiltersLine(
  filters: Array<{ label: string; on?: boolean | string | string[] | null }>
): string | undefined {
  const parts = filters
    .map((f) => {
      const label = f.label.trim();
      if (!label) return null;
      const on = f.on;
      if (Array.isArray(on)) {
        const vals = on.map((v) => String(v).trim()).filter(Boolean);
        if (!vals.length) return null;
        return `${label} ${vals.join(' · ')}`;
      }
      if (typeof on === 'string') {
        const s = on.trim();
        if (!s) return null;
        return `${label} ${s}`;
      }
      if (!on) return null;
      return label;
    })
    .filter(Boolean);
  if (!parts.length) return undefined;
  return parts.join(', ');
}

/** Bill/return heading: bold id + plain meta (customer · payment · date). */
export function reportSectionHeading(
  lead: string,
  rest: Array<string | null | undefined | false> = []
): { title: string; titleLead: string; titleRest?: string } {
  const titleLead = String(lead || '').trim();
  const titleRest = joinReportFilterLine(rest);
  return {
    titleLead,
    ...(titleRest ? { titleRest } : {}),
    title: joinReportFilterLine([titleLead, titleRest]) || titleLead,
  };
}

/** Row cells for reports that expose both Date and Date & Time columns. */
export function reportTimestampCells(raw: string | Date | null | undefined): {
  date: string;
  dateTime: string;
} {
  return {
    date: formatReportDate(raw),
    dateTime: formatReportDateTime(raw),
  };
}

export function reportDateColMetaLeft<K extends string = 'date'>(
  key: K = 'date' as K
): { key: K; label: string; align: 'left' } {
  return { key, label: REPORT_DATE_LABEL, align: 'left' };
}

export function reportDateColMeta<K extends string = 'date'>(
  key: K = 'date' as K
): { key: K; label: string; align: 'left' } {
  return { key, label: REPORT_DATE_LABEL, align: 'left' };
}

export function reportDateTimeColMeta<K extends string = 'dateTime'>(
  key: K = 'dateTime' as K
): { key: K; label: string; align: 'left' } {
  return { key, label: REPORT_DATETIME_LABEL, align: 'left' };
}

/** Shared letterhead fields for jsreport table prints (logo, address, print time). */
export function reportShopChrome(
  settings: {
    companyName?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
  } | null | undefined,
  shopType: string,
  logoUrl?: string | null
) {
  return {
    shopName: settings?.companyName?.trim() || getEditionShopFallback(shopType),
    shopAddress: settings?.address || null,
    shopPhone: settings?.phone || null,
    shopEmail: settings?.email || null,
    logoUrl: logoUrl ?? null,
    edition: shopType,
    printedAt: formatReportDateTime(new Date()),
  };
}
