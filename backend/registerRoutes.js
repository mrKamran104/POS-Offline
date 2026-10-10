/**
 * Register all HTTP route modules on the Express app.
 */
import { canPerformAction } from './permissions.js';
import { registerAuthRoutes } from './routes/authRoutes.js';
import { registerHealthRoutes } from './routes/healthRoutes.js';
import { registerProductRoutes } from './routes/productRoutes.js';
import { registerSupplierRoutes } from './routes/supplierRoutes.js';
import { registerPurchaseRoutes } from './routes/purchaseRoutes.js';
import { registerPurchaseOrderRoutes } from './routes/purchaseOrderRoutes.js';
import { registerCustomerRoutes } from './routes/customerRoutes.js';
import { registerInvoiceRoutes } from './routes/invoiceRoutes.js';
import { registerReturnRoutes } from './routes/returnRoutes.js';
import { registerSettingsRoutes } from './routes/settingsRoutes.js';
import { registerCreditRoutes } from './routes/creditRoutes.js';
import { registerDayCloseRoutes } from './routes/dayCloseRoutes.js';
import { registerHeldBillRoutes } from './routes/heldBillRoutes.js';
import { registerPurchaseReturnRoutes } from './routes/purchaseReturnRoutes.js';
import { registerPayableRoutes } from './routes/payableRoutes.js';
import { registerStockAdjustRoutes } from './routes/stockAdjustRoutes.js';
import { registerExpenseRoutes } from './routes/expenseRoutes.js';
import { registerQuotationRoutes } from './routes/quotationRoutes.js';
import { registerPriceListRoutes } from './routes/priceListRoutes.js';
import { registerReportRoutes } from './routes/reportRoutes.js';
import { registerVoucherRoutes } from './routes/voucherRoutes.js';

const MAX_USERS = 5;
const MAX_CASHIERS = 4;

/**
 * @param {import('express').Express} app
 * @param {ReturnType<import('./createAppContext.js').createAppContext>} ctx
 * @param {{ APP_VERSION: string, dbProvider: string, dbPath: string }} meta
 */
export function registerRoutes(app, ctx, meta) {
  const {
    attachUser,
    requireAdmin,
    requirePage,
    requireAction,
    requireSelfOrAdmin,
    authRepository,
    prisma,
    writeAudit,
    shopTypeMode,
    shopTypeLocked,
    refreshTemplateConfigCache,
    getTemplateConfig,
    getShopTimezone,
    getCachedTemplateConfig,
    isBusinessDateClosed,
    toDateKeyInTz,
    isDayCloseEnforced,
    productsRepository,
    stockService,
    stockRepository,
    suppliersRepository,
    supplierPayables,
    commercialRepository,
    customersRepository,
    customerCredit,
    salesRepository,
    settingsRepository,
    heldBillsRepository,
    reportingRepository,
    dataDir,
  } = ctx;

  registerAuthRoutes(app, {
    attachUser,
    requireAdmin,
    requireSelfOrAdmin,
    authRepository,
    prisma,
    writeAudit,
    shopTypeMode,
    refreshTemplateConfigCache,
    getTemplateConfig,
    MAX_USERS,
    MAX_CASHIERS,
  });

  const { mapInvoice } = registerInvoiceRoutes(app, {
    attachUser,
    requirePage,
    requireAction,
    authRepository,
    salesRepository,
    productsRepository,
    stockService,
    customerCredit,
    customersRepository,
    writeAudit,
    getTemplateConfig,
    getShopTimezone,
    isBusinessDateClosed,
    toDateKeyInTz,
    prisma,
    settingsRepository,
  });

  registerProductRoutes(app, {
    attachUser,
    requireAction,
    productsRepository,
    stockService,
    stockRepository,
    salesRepository,
    writeAudit,
    getCachedTemplateConfig,
  });

  registerSupplierRoutes(app, {
    attachUser,
    requireAction,
    suppliersRepository,
    supplierPayables,
    writeAudit,
    isBusinessDateClosed,
    toDateKeyInTz,
    getShopTimezone,
  });

  registerPurchaseRoutes(app, {
    attachUser,
    requirePage,
    requireAction,
    commercialRepository,
    suppliersRepository,
    supplierPayables,
    productsRepository,
    stockService,
    writeAudit,
    isBusinessDateClosed,
    toDateKeyInTz,
    getShopTimezone,
    getTemplateConfig,
    prisma,
  });

  registerCustomerRoutes(app, {
    attachUser,
    requireAction,
    customersRepository,
    customerCredit,
    salesRepository,
    writeAudit,
    isBusinessDateClosed,
    toDateKeyInTz,
    getShopTimezone,
  });

  registerReturnRoutes(app, {
    attachUser,
    requirePage,
    requireAction,
    salesRepository,
    stockService,
    writeAudit,
    getShopTimezone,
    isBusinessDateClosed,
    toDateKeyInTz,
    mapInvoice,
  });

  registerSettingsRoutes(app, {
    attachUser,
    requirePage,
    settingsRepository,
    writeAudit,
    shopTypeMode,
    shopTypeLocked,
    refreshTemplateConfigCache,
    dataDir,
  });

  registerCreditRoutes(app, {
    attachUser,
    requirePage,
    requireAction,
    customerCredit,
    customersRepository,
    salesRepository,
    writeAudit,
    getShopTimezone,
    isBusinessDateClosed,
    toDateKeyInTz,
  });

  registerDayCloseRoutes(app, {
    attachUser,
    requirePage,
    requireAction,
    salesRepository,
    supplierPayables,
    writeAudit,
    getShopTimezone,
    isBusinessDateClosed,
    toDateKeyInTz,
    isDayCloseEnforced,
  });

  registerHeldBillRoutes(app, {
    attachUser,
    requirePage,
    heldBillsRepository,
  });

  const sharedCommercial = {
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
    isBusinessDateClosed,
    prisma,
    settingsRepository,
  };

  registerPurchaseReturnRoutes(app, sharedCommercial);
  registerPurchaseOrderRoutes(app, sharedCommercial);
  registerPayableRoutes(app, sharedCommercial);
  registerStockAdjustRoutes(app, sharedCommercial);
  registerExpenseRoutes(app, sharedCommercial);
  registerQuotationRoutes(app, sharedCommercial);
  registerPriceListRoutes(app, sharedCommercial);
  registerReportRoutes(app, sharedCommercial);

  registerVoucherRoutes(app, {
    attachUser,
    requirePage,
    suppliersRepository,
    customersRepository,
  });

  registerHealthRoutes(app, {
    prisma,
    dbProvider: meta.dbProvider,
    APP_VERSION: meta.APP_VERSION,
    dataDir,
    dbPath: meta.dbPath,
    shopTypeMode,
  });

  return { mapInvoice };
}
