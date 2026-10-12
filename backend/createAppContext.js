/**
 * Build shared app dependencies (repos, services, auth, template cache).
 * Used by server.js route registration — keeps wiring in one place.
 */
import { createAuthRepository } from './repositories/authRepository.js';
import { createSettingsRepository } from './repositories/settingsRepository.js';
import { createCustomersRepository } from './repositories/customersRepository.js';
import { createSuppliersRepository } from './repositories/suppliersRepository.js';
import { createVouchersRepository } from './repositories/vouchersRepository.js';
import { createProductsRepository } from './repositories/productsRepository.js';
import { createCommercialRepository } from './repositories/commercialRepository.js';
import { createSalesRepository } from './repositories/salesRepository.js';
import { createReportingRepository } from './repositories/reportingRepository.js';
import { createStockRepository } from './repositories/stockRepository.js';
import { createHeldBillsRepository } from './repositories/heldBillsRepository.js';
import { createAuditRepository } from './repositories/auditRepository.js';
import { createStockService } from './services/stockService.js';
import { createSupplierPayablesService } from './services/supplierPayables.js';
import { createCustomerCreditService } from './services/customerCredit.js';
import { createAuditService } from './services/audit.js';
import { createAuthMiddleware } from './middleware/auth.js';
import { toDateKeyInTz as toDateKeyInTzShared } from './utils/dateKey.js';
import {
  normalizeShopType,
  enforceEditionShopType,
  resolveEditionFooterText,
} from './shopType.js';
import { parseTemplateConfig, templateShopTimezone } from './templateConfig.js';

/**
 * @param {{
 *   prisma: import('@prisma/client').PrismaClient,
 *   shopTypeMode: string,
 *   shopTypeLocked: boolean,
 *   dataDir: string,
 * }} opts
 */
export function createAppContext({ prisma, shopTypeMode, shopTypeLocked, dataDir }) {
  const authRepository = createAuthRepository(prisma);
  const settingsRepository = createSettingsRepository(prisma);
  const customersRepository = createCustomersRepository(prisma);
  const customerCredit = createCustomerCreditService(customersRepository);
  const suppliersRepository = createSuppliersRepository(prisma);
  const vouchersRepository = createVouchersRepository(prisma);
  const supplierPayables = createSupplierPayablesService(suppliersRepository);
  const productsRepository = createProductsRepository(prisma);
  const commercialRepository = createCommercialRepository(prisma);
  const salesRepository = createSalesRepository(prisma);
  const reportingRepository = createReportingRepository(prisma);
  const stockRepository = createStockRepository(prisma);
  const heldBillsRepository = createHeldBillsRepository(prisma);
  const auditRepository = createAuditRepository(prisma);
  const stockService = createStockService(prisma);
  const writeAudit = createAuditService(auditRepository);

  const { attachUser, requireAdmin, requirePage, requireAction, requireSelfOrAdmin } =
    createAuthMiddleware(authRepository);

  let cachedTemplateConfig = null;
  let cachedShopTimezone = 'Asia/Karachi';

  async function refreshTemplateConfigCache() {
    const row = await settingsRepository.getInvoiceSettings();
    let tpl = parseTemplateConfig(row?.template_config);
    if (row?.id) {
      const beforeJson = JSON.stringify(tpl);
      const beforeFooter = row.footer_text || '';
      if (shopTypeLocked) enforceEditionShopType(tpl, shopTypeMode);
      const effectiveType = shopTypeLocked
        ? shopTypeMode
        : normalizeShopType(tpl?.shopType);
      const footerHealed = resolveEditionFooterText(effectiveType, beforeFooter);
      const tplChanged = JSON.stringify(tpl) !== beforeJson;
      const footerChanged = footerHealed !== beforeFooter;
      if (tplChanged || footerChanged) {
        const patch = {};
        if (tplChanged) patch.template_config = JSON.stringify(tpl);
        if (footerChanged) patch.footer_text = footerHealed;
        await settingsRepository.updateInvoiceSettings(row.id, patch);
        if (tplChanged) tpl = parseTemplateConfig(JSON.stringify(tpl));
      }
    }
    cachedTemplateConfig = tpl;
    cachedShopTimezone = templateShopTimezone(cachedTemplateConfig);
    return cachedTemplateConfig;
  }

  async function getTemplateConfig() {
    if (!cachedTemplateConfig) await refreshTemplateConfigCache();
    return cachedTemplateConfig;
  }

  function getShopTimezone() {
    return cachedShopTimezone || 'Asia/Karachi';
  }

  function getCachedTemplateConfig() {
    return cachedTemplateConfig || {};
  }

  function isDayCloseEnforced() {
    return (cachedTemplateConfig || {}).enableDayClose !== false;
  }

  async function isBusinessDateClosed(dateKey) {
    if (!dateKey || !isDayCloseEnforced()) return false;
    return !!(await salesRepository.getDayCloseByBusinessDate(dateKey));
  }

  function toDateKeyInTz(dateInput, timeZone = 'Asia/Karachi') {
    return toDateKeyInTzShared(dateInput, timeZone);
  }

  return {
    prisma,
    dataDir,
    shopTypeMode,
    shopTypeLocked,
    authRepository,
    settingsRepository,
    customersRepository,
    customerCredit,
    suppliersRepository,
    vouchersRepository,
    supplierPayables,
    productsRepository,
    commercialRepository,
    salesRepository,
    reportingRepository,
    stockRepository,
    heldBillsRepository,
    auditRepository,
    stockService,
    writeAudit,
    attachUser,
    requireAdmin,
    requirePage,
    requireAction,
    requireSelfOrAdmin,
    refreshTemplateConfigCache,
    getTemplateConfig,
    getShopTimezone,
    getCachedTemplateConfig,
    isDayCloseEnforced,
    isBusinessDateClosed,
    toDateKeyInTz,
  };
}
