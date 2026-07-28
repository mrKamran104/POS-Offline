/** Shop-calendar date helpers (avoid UTC toISOString day shift). */

export function readShopTimezone(db) {
  try {
    const row = db.prepare('SELECT template_config FROM invoice_settings LIMIT 1').get();
    if (row?.template_config) {
      const parsed = JSON.parse(row.template_config);
      const tz = String(parsed?.timezone || '').trim();
      if (tz) return tz;
    }
    return 'Asia/Karachi';
  } catch {
    return 'Asia/Karachi';
  }
}

/** YYYY-MM-DD in an IANA timezone. */
export function calendarDateKey(date = new Date(), timeZone = 'Asia/Karachi') {
  return date.toLocaleDateString('en-CA', { timeZone: timeZone || 'Asia/Karachi' });
}

export function shopTodayKey(db) {
  return calendarDateKey(new Date(), readShopTimezone(db));
}

/** Add calendar days to a YYYY-MM-DD key (UTC arithmetic on the date parts). */
export function addCalendarDays(dateKey, days) {
  const [y, m, d] = String(dateKey || '')
    .slice(0, 10)
    .split('-')
    .map((n) => Number(n));
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d + Number(days || 0)));
  return dt.toISOString().slice(0, 10);
}

/** Offset ms such that utcMs + offset ≈ wall time in timeZone at that instant. */
export function timezoneOffsetMs(date, timeZone = 'Asia/Karachi') {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone: timeZone || 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });
  const parts = dtf.formatToParts(date);
  const get = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
  const asUTC = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return asUTC - date.getTime();
}

/** UTC Date for local wall clock dateKey @ hour:minute:second in timeZone. */
export function zonedWallTimeToUtc(dateKey, hour, minute, second, timeZone = 'Asia/Karachi') {
  const [y, m, d] = String(dateKey || '')
    .slice(0, 10)
    .split('-')
    .map((n) => Number(n));
  if (!y || !m || !d) return new Date(NaN);
  let utc = new Date(Date.UTC(y, m - 1, d, hour, minute, second));
  for (let i = 0; i < 4; i++) {
    const offset = timezoneOffsetMs(utc, timeZone);
    utc = new Date(Date.UTC(y, m - 1, d, hour, minute, second) - offset);
  }
  return utc;
}

/**
 * Inclusive start / exclusive end UTC instants for a shop calendar day.
 * @returns {{ start: Date, end: Date }}
 */
export function shopDayUtcBounds(dateKey, timeZone = 'Asia/Karachi') {
  const start = zonedWallTimeToUtc(dateKey, 0, 0, 0, timeZone);
  const end = zonedWallTimeToUtc(addCalendarDays(dateKey, 1), 0, 0, 0, timeZone);
  return { start, end };
}

/** SQLite datetime('now')-style UTC string: YYYY-MM-DD HH:MM:SS */
export function toSqliteUtc(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  return date.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '');
}

/**
 * SQL bounds for created_at filter on shop calendar from/to keys.
 * @returns {{ startSql: string|null, endSql: string|null }}
 */
export function shopRangeUtcSql(fromKey, toKey, timeZone = 'Asia/Karachi') {
  let startSql = null;
  let endSql = null;
  if (fromKey && /^\d{4}-\d{2}-\d{2}$/.test(fromKey)) {
    startSql = toSqliteUtc(shopDayUtcBounds(fromKey, timeZone).start);
  }
  if (toKey && /^\d{4}-\d{2}-\d{2}$/.test(toKey)) {
    endSql = toSqliteUtc(shopDayUtcBounds(toKey, timeZone).end);
  }
  return { startSql, endSql };
}

/** Parse sqlite/ISO timestamps as UTC, then YYYY-MM-DD in shop TZ. */
export function toDateKeyInTz(dateInput, timeZone = 'Asia/Karachi') {
  const d =
    dateInput instanceof Date
      ? dateInput
      : (() => {
          const s = String(dateInput || '').trim();
          if (!s) return new Date(NaN);
          if (/[zZ]$/.test(s) || /[+-]\d{2}:\d{2}$/.test(s)) return new Date(s);
          if (s.includes('T')) return new Date(`${s}Z`);
          return new Date(`${s.replace(' ', 'T')}Z`);
        })();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-CA', { timeZone: timeZone || 'Asia/Karachi' });
}

/** Inclusive shop-calendar from/to filter for a created_at-like value. */
export function inShopDateRange(createdAt, from, to, timeZone = 'Asia/Karachi') {
  const key = toDateKeyInTz(createdAt, timeZone);
  if (!key) return false;
  if (from && key < from) return false;
  if (to && key > to) return false;
  return true;
}

/** Prefer query tz, else shop settings. */
export function resolveReportTz(db, reqTz) {
  const q = String(reqTz || '').trim();
  if (q) return q;
  return readShopTimezone(db);
}

/**
 * Build SQL WHERE fragments for shop-calendar range on a datetime column.
 * @returns {{ clauses: string[], params: any[] }}
 */
export function shopRangeWhereSql(fromKey, toKey, timeZone, column = 'created_at') {
  const { startSql, endSql } = shopRangeUtcSql(fromKey, toKey, timeZone);
  const clauses = [];
  const params = [];
  if (startSql) {
    clauses.push(`${column} >= ?`);
    params.push(startSql);
  }
  if (endSql) {
    clauses.push(`${column} < ?`);
    params.push(endSql);
  }
  return { clauses, params };
}
