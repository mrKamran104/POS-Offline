/**
 * Snapshot fields stored on day_close audit meta (and used to enrich older empty logs).
 */

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round2(v) {
  return Math.round(num(v) * 100) / 100;
}

/**
 * @param {object} opts
 * @param {string} opts.businessDate
 * @param {number|string} [opts.openingCash]
 * @param {number|string} [opts.closingCash]
 * @param {string|null} [opts.notes]
 * @param {string|null} [opts.closedBy]
 * @param {object} [opts.summary] — buildDaySummary result or parsed day_closes.summary
 */
export function buildDayCloseAuditMeta({
  businessDate,
  openingCash = 0,
  closingCash = 0,
  notes = null,
  closedBy = null,
  summary = {},
} = {}) {
  const s = summary && typeof summary === 'object' ? summary : {};
  const opening = round2(openingCash);
  const closing = round2(closingCash);
  const estimated = round2(s.estimatedCash);
  const expected = round2(opening + estimated);
  const byPayment = s.byPayment && typeof s.byPayment === 'object' ? s.byPayment : {};

  return {
    businessDate: businessDate || s.businessDate || null,
    openingCash: opening,
    closingCash: closing,
    estimatedCash: estimated,
    expectedCash: expected,
    cashVariance: round2(closing - expected),
    invoiceCount: Number(s.invoiceCount) || 0,
    salesTotal: round2(s.salesTotal),
    cashSales: round2(byPayment.cash),
    returnsCount: Number(s.returnsCount) || 0,
    returnsTotal: round2(s.returnsTotal),
    expensesCount: Number(s.expensesCount) || 0,
    expensesTotal: round2(s.expensesTotal),
    purchasesTotal: round2(s.purchasesTotal),
    creditCollected: round2(s.creditCollected),
    /** Redacted in audit API unless admin / view.profit */
    profit: s.profitTotal != null ? round2(s.profitTotal) : null,
    notes: notes != null && String(notes).trim() ? String(notes).trim() : null,
    closedBy: closedBy || null,
  };
}

/** Build meta from a day_closes DB row (for enriching older audit events). */
export function dayCloseMetaFromRow(row) {
  if (!row) return null;
  let summary = {};
  try {
    summary = JSON.parse(row.summary || '{}');
  } catch {
    summary = {};
  }
  return buildDayCloseAuditMeta({
    businessDate: row.business_date,
    openingCash: row.opening_cash,
    closingCash: row.closing_cash,
    notes: row.notes,
    closedBy: row.closed_by,
    summary,
  });
}
