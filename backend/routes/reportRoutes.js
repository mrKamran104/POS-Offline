/**
 * Computed reports (stock, P&L, audit, aging, analytics).
 */
import { registerReportStockRoutes } from './reportStockRoutes.js';
import { registerReportSalesRoutes } from './reportSalesRoutes.js';
import { registerReportFinanceRoutes } from './reportFinanceRoutes.js';
import { registerReportJsreportRoutes } from './reportJsreportRoutes.js';

export function registerReportRoutes(app, deps) {
  registerReportStockRoutes(app, deps);
  registerReportSalesRoutes(app, deps);
  registerReportFinanceRoutes(app, deps);
  registerReportJsreportRoutes(app, deps);
}
