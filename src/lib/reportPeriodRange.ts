export type ReportPeriodPreset =
  | 'today'
  | 'yesterday'
  | 'week'
  | 'month'
  | 'lastMonth'
  | 'year'
  | 'custom';

export type ReportPeriodRange = {
  from: string;
  to: string;
  prevFrom?: string;
  prevTo?: string;
};

type PeriodContext = {
  todayKey: () => string;
  subDaysFromKey: (key: string, days: number) => string;
  nowParts: () => { year: number; month: number };
};

function padMonth(n: number) {
  return String(n).padStart(2, '0');
}

function withPrior(
  range: { from: string; to: string },
  prior: { prevFrom: string; prevTo: string },
  includePrior: boolean
): ReportPeriodRange {
  return includePrior ? { ...range, ...prior } : range;
}

/** Resolve preset + optional custom dates into from/to (and optional prior period). */
export function resolveReportPeriodRange(
  preset: ReportPeriodPreset,
  customStart: string,
  customEnd: string,
  ctx: PeriodContext,
  options?: { includePriorPeriod?: boolean }
): ReportPeriodRange {
  const today = ctx.todayKey();
  const includePrior = options?.includePriorPeriod === true;
  const { year, month } = ctx.nowParts();
  const monthStart = `${year}-${padMonth(month)}-01`;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const monthEnd = ctx.subDaysFromKey(`${nextYear}-${padMonth(nextMonth)}-01`, 1);
  const lastMonthNum = month === 1 ? 12 : month - 1;
  const lastMonthYear = month === 1 ? year - 1 : year;
  const lastMonthStart = `${lastMonthYear}-${padMonth(lastMonthNum)}-01`;
  const lastMonthEnd = ctx.subDaysFromKey(monthStart, 1);

  if (preset === 'today') {
    const prev = ctx.subDaysFromKey(today, 1);
    return withPrior({ from: today, to: today }, { prevFrom: prev, prevTo: prev }, includePrior);
  }

  if (preset === 'yesterday') {
    const day = ctx.subDaysFromKey(today, 1);
    const prev = ctx.subDaysFromKey(today, 2);
    return withPrior({ from: day, to: day }, { prevFrom: prev, prevTo: prev }, includePrior);
  }

  if (preset === 'week') {
    const from = ctx.subDaysFromKey(today, 6);
    return withPrior(
      { from, to: today },
      { prevFrom: ctx.subDaysFromKey(today, 13), prevTo: ctx.subDaysFromKey(today, 7) },
      includePrior
    );
  }

  if (preset === 'lastMonth') {
    const prevPrevMonth = lastMonthNum === 1 ? 12 : lastMonthNum - 1;
    const prevPrevYear = lastMonthNum === 1 ? lastMonthYear - 1 : lastMonthYear;
    const prevFrom = `${prevPrevYear}-${padMonth(prevPrevMonth)}-01`;
    const prevTo = ctx.subDaysFromKey(lastMonthStart, 1);
    return withPrior(
      { from: lastMonthStart, to: lastMonthEnd },
      { prevFrom, prevTo },
      includePrior
    );
  }

  if (preset === 'year') {
    const from = `${year}-01-01`;
    const sameDayLastYear = `${year - 1}-${today.slice(5)}`;
    return withPrior(
      { from, to: today },
      { prevFrom: `${year - 1}-01-01`, prevTo: sameDayLastYear },
      includePrior
    );
  }

  if (preset === 'custom') {
    const [sy, sm, sd] = customStart.split('-').map(Number);
    const [ey, em, ed] = customEnd.split('-').map(Number);
    const days = Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86400000);
    if (includePrior) {
      const prevTo = ctx.subDaysFromKey(customStart, 1);
      const prevFrom = ctx.subDaysFromKey(prevTo, days);
      return { from: customStart, to: customEnd, prevFrom, prevTo };
    }
    return { from: customStart, to: customEnd };
  }

  if (includePrior) {
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonthStart = `${prevYear}-${padMonth(prevMonth)}-01`;
    const prevMonthEnd = ctx.subDaysFromKey(monthStart, 1);
    return {
      from: monthStart,
      to: monthEnd,
      prevFrom: prevMonthStart,
      prevTo: prevMonthEnd,
    };
  }

  return { from: monthStart, to: monthEnd };
}
