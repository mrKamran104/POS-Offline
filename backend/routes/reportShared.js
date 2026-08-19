import { resolveReportTz, inShopDateRange } from '../utils/dateKey.js';

export function createReportHelpers({ getShopTimezone, canPerformAction, toDateKeyInTz }) {
  void toDateKeyInTz;

  function reportTz(req) {
    return resolveReportTz(req.query?.tz, getShopTimezone());
  }

  function inRangeAt(at, from, to, tz) {
    return inShopDateRange(at, from, to, tz);
  }

  function canViewCostPrice(req) {
    return req.user?.role === 'admin' || canPerformAction(req.perms, 'view.costPrice');
  }

  function stripPurchaseReportItem(item, canViewCost) {
    if (canViewCost || !item || typeof item !== 'object') return item;
    const out = { ...item };
    delete out.tradePrice;
    delete out.costPrice;
    delete out.total;
    return out;
  }

  function stripPurchaseReportMoney(doc, canViewCost) {
    if (canViewCost || !doc || typeof doc !== 'object') return doc;
    return {
      ...doc,
      subtotal: null,
      discount: null,
      tax: null,
      total: null,
    };
  }

  function stripExpiryLossCostFields(report, canViewCost) {
    if (canViewCost || !report) return report;
    return {
      ...report,
      rows: (report.rows || []).map((row) => {
        const { unitCost, value, ...rest } = row;
        void unitCost;
        void value;
        return rest;
      }),
      totals: {
        ...report.totals,
        disposalLoss: undefined,
        returnValue: undefined,
        onShelfValue: undefined,
      },
    };
  }

  return {
    reportTz,
    inRangeAt,
    canViewCostPrice,
    stripPurchaseReportItem,
    stripPurchaseReportMoney,
    stripExpiryLossCostFields,
  };
}
