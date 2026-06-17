/** Shop locale defaults (Pakistan) */
export const DEFAULT_TIMEZONE = 'Asia/Karachi';
export const DEFAULT_CURRENCY = 'Rs';

export const TIMEZONE_OPTIONS = [
  { value: 'Asia/Karachi', label: 'Pakistan (PKT)' },
  { value: 'Asia/Dubai', label: 'United Arab Emirates' },
  { value: 'Asia/Riyadh', label: 'Saudi Arabia' },
  { value: 'Asia/Kolkata', label: 'India (IST)' },
  { value: 'UTC', label: 'UTC' },
] as const;

export function formatMoney(amount: number, symbol: string = DEFAULT_CURRENCY): string {
  return `${symbol} ${amount.toFixed(2)}`;
}

/** Parse API/DB timestamps (SQLite UTC strings, ISO) into a Date for shop-timezone display */
export function parseStoredTimestamp(date: Date | string): Date {
  if (date instanceof Date) return date;
  const s = date.trim();
  if (!s) return new Date(NaN);
  if (/[zZ]$/.test(s) || /[+-]\d{2}:\d{2}$/.test(s)) {
    return new Date(s);
  }
  if (s.includes('T')) {
    return new Date(`${s}Z`);
  }
  // SQLite datetime('now') → "YYYY-MM-DD HH:MM:SS" (UTC, no suffix)
  return new Date(`${s.replace(' ', 'T')}Z`);
}

export function toShopDateKey(date: Date | string, timeZone: string = DEFAULT_TIMEZONE): string {
  const d = parseStoredTimestamp(date);
  return d.toLocaleDateString('en-CA', { timeZone });
}

export function toShopMonthKey(date: Date | string, timeZone: string = DEFAULT_TIMEZONE): string {
  return toShopDateKey(date, timeZone).slice(0, 7);
}

export function isShopToday(date: Date | string, timeZone: string = DEFAULT_TIMEZONE): boolean {
  return toShopDateKey(date, timeZone) === toShopDateKey(new Date(), timeZone);
}

export function isShopWithinDays(date: Date | string, days: number, timeZone: string = DEFAULT_TIMEZONE): boolean {
  const key = toShopDateKey(date, timeZone);
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  return key >= toShopDateKey(cutoff, timeZone);
}

export function isShopInMonth(date: Date | string, year: number, month: number, timeZone: string = DEFAULT_TIMEZONE): boolean {
  const d = parseStoredTimestamp(date);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(d);
  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const m = Number(parts.find((p) => p.type === 'month')?.value);
  return y === year && m === month;
}

export function getShopNowParts(timeZone: string = DEFAULT_TIMEZONE): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(new Date());
  return {
    year: Number(parts.find((p) => p.type === 'year')?.value),
    month: Number(parts.find((p) => p.type === 'month')?.value),
  };
}

export function subShopDateKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d - days, 12, 0, 0));
  return dt.toISOString().slice(0, 10);
}

export function isShopDateInRange(
  date: Date | string,
  startKey: string,
  endKey: string,
  timeZone: string = DEFAULT_TIMEZONE
): boolean {
  const key = toShopDateKey(date, timeZone);
  return key >= startKey && key <= endKey;
}

function toShopWeekday(d: Date, timeZone: string): number {
  const wd = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short' }).format(d);
  const map: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return map[wd] ?? 0;
}

export function getShopWeekStartKey(timeZone: string = DEFAULT_TIMEZONE, weekStartsOn: 0 | 1 = 0): string {
  const todayKey = toShopDateKey(new Date(), timeZone);
  const [y, m, d] = todayKey.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const dow = toShopWeekday(utc, timeZone);
  const diff = (dow - weekStartsOn + 7) % 7;
  return subShopDateKey(todayKey, diff);
}

export function isShopThisWeek(
  date: Date | string,
  timeZone: string = DEFAULT_TIMEZONE,
  weekStartsOn: 0 | 1 = 0
): boolean {
  const key = toShopDateKey(date, timeZone);
  const weekStart = getShopWeekStartKey(timeZone, weekStartsOn);
  const todayKey = toShopDateKey(new Date(), timeZone);
  return key >= weekStart && key <= todayKey;
}

export type ShopDateStyle = 'short' | 'medium' | 'long' | 'date' | 'time' | 'datetime';

const DATE_STYLE_PRESETS: Record<ShopDateStyle, Intl.DateTimeFormatOptions> = {
  short: { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true },
  medium: { dateStyle: 'medium', timeStyle: 'short' },
  long: { dateStyle: 'full', timeStyle: 'medium' },
  date: { day: '2-digit', month: 'short', year: 'numeric' },
  time: { hour: 'numeric', minute: '2-digit', hour12: true },
  datetime: { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true },
};

export function formatShopDate(
  date: Date | string,
  timeZone: string = DEFAULT_TIMEZONE,
  style: ShopDateStyle = 'medium'
): string {
  const d = parseStoredTimestamp(date);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-PK', { ...DATE_STYLE_PRESETS[style], timeZone }).format(d);
}

export function getShopNowPreview(timeZone: string = DEFAULT_TIMEZONE): string {
  return formatShopDate(new Date(), timeZone, 'datetime');
}
