/**
 * Aggregator for Abuzar-style modules (purchase returns, payables, stock adjust,
 * expenses, quotations, price list, reports). Prefer importing individual
 * register*Routes from backend/routes/ when adding new wiring.
 */
import { registerPurchaseReturnRoutes } from './routes/purchaseReturnRoutes.js';
import { registerPayableRoutes } from './routes/payableRoutes.js';
import { registerStockAdjustRoutes } from './routes/stockAdjustRoutes.js';
import { registerExpenseRoutes } from './routes/expenseRoutes.js';
import { registerQuotationRoutes } from './routes/quotationRoutes.js';
import { registerPriceListRoutes } from './routes/priceListRoutes.js';
import { registerReportRoutes } from './routes/reportRoutes.js';

export function registerAbuzarRoutes(app, deps) {
  const {
    attachUser,
    requireAdmin,
    requirePage,
    requireAction,
    canPerformAction,
    uuidv4,
    toDateKeyInTz,
    customerCredit = null,
    suppliersRepository = null,
    supplierPayables = null,
    commercialRepository = null,
    reportingRepository = null,
    stockRepository = null,
    salesRepository = null,
    stockService = null,
    productsRepository = null,
    writeAudit = async () => {},
    getTemplateConfig = async () => ({}),
    getShopTimezone = () => 'Asia/Karachi',
    mapInvoice = async (row) => row,
    isBusinessDateClosed,
  } = deps;

  // Local day-close gate when caller does not inject one (legacy).
  async function resolveIsBusinessDateClosed(dateKey) {
    if (typeof isBusinessDateClosed === 'function') {
      return isBusinessDateClosed(dateKey);
    }
    if (!dateKey || !salesRepository) return false;
    const tpl = await getTemplateConfig();
    if (tpl?.enableDayClose === false) return false;
    return !!(await salesRepository.getDayCloseByBusinessDate(dateKey));
  }

  const shared = {
    attachUser,
    requirePage,
    requireAction,
    canPerformAction,
    commercialRepository,
    suppliersRepository,
    supplierPayables,
    stockRepository,
    stockService,
    productsRepository,
    salesRepository,
    reportingRepository,
    customerCredit,
    writeAudit,
    getTemplateConfig,
    getShopTimezone,
    mapInvoice,
    toDateKeyInTz,
    isBusinessDateClosed: resolveIsBusinessDateClosed,
  };

  registerPurchaseReturnRoutes(app, shared);
  registerPayableRoutes(app, shared);
  registerStockAdjustRoutes(app, shared);
  registerExpenseRoutes(app, shared);
  registerQuotationRoutes(app, shared);
  registerPriceListRoutes(app, shared);
  registerReportRoutes(app, shared);

  void requireAdmin;
  void uuidv4;
}
