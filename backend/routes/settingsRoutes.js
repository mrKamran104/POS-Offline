/**
 * Shop profile, invoice template, and logo settings.
 */
import { v4 as uuidv4 } from 'uuid';
import {
  deleteLogoFile,
  findLogoFile,
  parseLogoUploadBody,
  readLogoFile,
  saveLogoFile,
  UPLOADED_LOGO_URL,
} from '../logoStorage.js';
import { sanitizeInvoiceSettingsBody, sanitizeAboutSettingsBody, sanitizeTemplateConfig } from '../printLimits.js';
import {
  getShopTypeDefaults,
  getShopTypePrintSeed,
  getShopTypeSeedIdentity,
  normalizeShopType,
  DEFAULT_SHOP_TYPE,
  resolveSetupShopType,
  enforceEditionShopType,
  resolveEditionFooterText,
  applyShopTypeDefaults,
} from '../shopType.js';
import { publicTemplateConfig, applyManagerPinToTemplate } from '../managerPin.js';
import {
  collectChanges,
  collectNestedChanges,
  withChangesMeta,
  changesSummarySuffix,
} from '../auditDiff.js';
import { canAccessPage } from '../permissions.js';
import { mergeFbrConfig, testFbrConnection } from '../services/fbrDigitalInvoice.js';

export function registerSettingsRoutes(app, {
  attachUser,
  requirePage,
  settingsRepository,
  writeAudit,
  shopTypeMode,
  shopTypeLocked,
  refreshTemplateConfigCache,
  dataDir,
}) {
  // ===================== SETTINGS ROUTES =====================

  // Get invoice settings
  app.get('/api/settings/invoice', attachUser, async (req, res) => {
    try {
      let settings = await settingsRepository.getInvoiceSettings();
      if (!settings) {
        const type = resolveSetupShopType(shopTypeMode, DEFAULT_SHOP_TYPE);
        const printSeed = getShopTypePrintSeed(type);
        const seedIdentity = getShopTypeSeedIdentity(type);
        const templateConfig = {
          ...getShopTypeDefaults(type),
          currencySymbol: 'Rs',
          timezone: 'Asia/Karachi',
          thermal: { ...printSeed.thermal },
          a4: { ...printSeed.a4 },
        };
        const id = uuidv4();
        settings = await settingsRepository.createInvoiceSettings({
          id,
          company_name: seedIdentity.companyName,
          address: '',
          phone: '',
          email: '',
          footer_text: seedIdentity.footerText,
          template_config: JSON.stringify(templateConfig),
        });
      }
      let templateConfig = {};
      if (settings.template_config) {
        try {
          templateConfig = JSON.parse(settings.template_config);
        } catch {
          templateConfig = {};
        }
      }
      // Pharmacy/general: heal edition shopType + default footer.
      const beforeJson = JSON.stringify(templateConfig);
      const beforeFooter = settings.footer_text || '';
      if (shopTypeLocked) enforceEditionShopType(templateConfig, shopTypeMode);
      applyShopTypeDefaults(templateConfig);
      const effectiveType = shopTypeLocked
        ? shopTypeMode
        : normalizeShopType(templateConfig.shopType);
      const footerHealed = resolveEditionFooterText(effectiveType, beforeFooter);
      const tplChanged = JSON.stringify(templateConfig) !== beforeJson;
      const footerChanged = footerHealed !== beforeFooter;
      if (tplChanged || footerChanged) {
        const patch = {};
        if (tplChanged) patch.template_config = JSON.stringify(templateConfig);
        if (footerChanged) patch.footer_text = footerHealed;
        settings = await settingsRepository.updateInvoiceSettings(settings.id, patch);
        await refreshTemplateConfigCache();
        if (settings.template_config) {
          try {
            templateConfig = JSON.parse(settings.template_config);
          } catch {
            /* keep healed object */
          }
        }
      }
      res.json({
        id: settings.id,
        companyName: settings.company_name,
        address: settings.address,
        phone: settings.phone,
        email: settings.email,
        footerText: settings.footer_text,
        templateConfig: publicTemplateConfig(templateConfig),
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Update invoice settings
  // Fields that belong to the admin-only "Settings" page (shop/tax/day-close/expiry
  // behavior), as opposed to the "Templates" page (receipt/print appearance) — a user
  // who only has `templates` access must not be able to change these via this shared
  // endpoint, even though `requirePage('settings', 'templates')` lets them call it.
  const SETTINGS_ONLY_TEMPLATE_FIELDS = [
    'currencySymbol',
    'timezone',
    'shopType',
    'showBatchExpiry',
    'lowStockThreshold',
    'enableDayClose',
    'confirmCashierOnBill',
    'enableCustomers',
    'enableQuotations',
    'enableSuppliers',
    'enablePurchases',
    'taxEnabled',
    'taxInclusive',
    'taxRatePercent',
    'taxLabel',
    'expiryWarnDays',
    'fbr',
    'managerPin',
    'clearManagerPin',
  ];

  app.put('/api/settings/invoice/:id', attachUser, requirePage('settings', 'templates'), async (req, res) => {
    try {
      const { id } = req.params;
      const {
        companyName,
        address,
        phone,
        email,
        footerText,
        templateConfig,
      } = sanitizeInvoiceSettingsBody(req.body);

      const beforeRow = await settingsRepository.getInvoiceSettingsById(id);
      let beforeTpl = {};
      if (beforeRow?.template_config) {
        try {
          beforeTpl = JSON.parse(beforeRow.template_config);
        } catch {
          beforeTpl = {};
        }
      }

      const canEditSettings = req.user.role === 'admin' || canAccessPage(req.perms, 'settings');
      if (templateConfig && typeof templateConfig === 'object' && !canEditSettings) {
        for (const field of SETTINGS_ONLY_TEMPLATE_FIELDS) {
          delete templateConfig[field];
        }
      }

      let templateJson;
      if (templateConfig !== undefined) {
        const existingTpl = beforeTpl;
        const sanitized = sanitizeTemplateConfig(templateConfig) || {};
        const merged = applyManagerPinToTemplate(
          { ...existingTpl, ...sanitized },
          canEditSettings
            ? {
                managerPin: templateConfig?.managerPin,
                clearManagerPin: templateConfig?.clearManagerPin,
              }
            : {}
        );
        // Keep stored FBR token when client sends blank (token is redacted on GET).
        if (canEditSettings && sanitized.fbr && typeof sanitized.fbr === 'object') {
          const prevFbr =
            existingTpl.fbr && typeof existingTpl.fbr === 'object' ? existingTpl.fbr : {};
          const incomingToken = String(sanitized.fbr.apiToken ?? '').trim();
          const keepToken = incomingToken || String(prevFbr.apiToken ?? prevFbr.token ?? '').trim();
          merged.fbr = mergeFbrConfig({
            ...prevFbr,
            ...sanitized.fbr,
            apiToken: keepToken,
          });
          delete merged.fbr.apiTokenConfigured;
        }
        if (!canEditSettings) {
          for (const field of SETTINGS_ONLY_TEMPLATE_FIELDS) {
            if (Object.prototype.hasOwnProperty.call(existingTpl, field)) {
              merged[field] = existingTpl[field];
            } else {
              delete merged[field];
            }
          }
        }
        enforceEditionShopType(merged, shopTypeMode);
        templateJson = JSON.stringify(merged);
      }

      // Only touch columns actually present in the request — callers like the
      // Settings page send just `{ templateConfig }`, and binding `undefined` for
      // the rest would null out (or fail to bind) the shop's company details.
      // Templates-only users may change print layout — not shop identity / footer.
      const updateData = {};
      if (canEditSettings && companyName !== undefined) {
        updateData.company_name = companyName;
      }
      if (canEditSettings && address !== undefined) {
        updateData.address = address;
      }
      if (canEditSettings && phone !== undefined) {
        updateData.phone = phone;
      }
      if (canEditSettings && email !== undefined) {
        updateData.email = email;
      }
      if (canEditSettings && footerText !== undefined) {
        updateData.footer_text = footerText;
      }
      if (templateJson !== undefined) {
        updateData.template_config = templateJson;
      }

      const settings = await settingsRepository.updateInvoiceSettings(id, updateData);
      await refreshTemplateConfigCache();
      let parsedTemplate = {};
      if (settings.template_config) {
        try {
          parsedTemplate = JSON.parse(settings.template_config);
        } catch {
          parsedTemplate = {};
        }
      }

      const seenFields = new Set();
      const uniqueSettingsChanges = [];
      for (const c of [
        ...collectChanges(
          {
            companyName: beforeRow?.company_name,
            address: beforeRow?.address,
            phone: beforeRow?.phone,
            email: beforeRow?.email,
            footerText: beforeRow?.footer_text,
          },
          {
            companyName: settings.company_name,
            address: settings.address,
            phone: settings.phone,
            email: settings.email,
            footerText: settings.footer_text,
          }
        ),
        ...collectNestedChanges(beforeTpl, parsedTemplate),
      ]) {
        if (seenFields.has(c.field)) continue;
        seenFields.add(c.field);
        uniqueSettingsChanges.push(c);
      }
      const beforePin = Boolean(beforeTpl.managerPinHash || beforeTpl.hasManagerPin);
      const afterPin = Boolean(parsedTemplate.managerPinHash || parsedTemplate.hasManagerPin);
      if (beforePin !== afterPin) {
        uniqueSettingsChanges.push({
          field: 'managerPin',
          from: beforePin ? '(set)' : null,
          to: afterPin ? '(set)' : null,
        });
      } else if (
        canEditSettings &&
        templateConfig &&
        (templateConfig.managerPin || templateConfig.clearManagerPin)
      ) {
        uniqueSettingsChanges.push({
          field: 'managerPin',
          from: '(set)',
          to: templateConfig.clearManagerPin ? null : '(changed)',
        });
      }

      await writeAudit(req, {
        action: 'update',
        entity: 'invoice_settings',
        entityId: id,
        summary: `Saved invoice settings${changesSummarySuffix(uniqueSettingsChanges)}`,
        meta: withChangesMeta(undefined, uniqueSettingsChanges, { always: true }),
      });
      res.json({
        id: settings.id,
        companyName: settings.company_name,
        address: settings.address,
        phone: settings.phone,
        email: settings.email,
        footerText: settings.footer_text,
        templateConfig: publicTemplateConfig(parsedTemplate),
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  function resolveStoredLogoUrl(stored, dataDir) {
    if (!stored) return null;
    if (stored === UPLOADED_LOGO_URL || String(stored).startsWith(`${UPLOADED_LOGO_URL}?`)) {
      return findLogoFile(dataDir) ? UPLOADED_LOGO_URL : null;
    }
    return stored;
  }

  // Get about settings
  app.get('/api/settings/about', attachUser, async (req, res) => {
    try {
      const settings = await settingsRepository.getAboutSettings();
      res.json({
        id: settings.id,
        logoUrl: resolveStoredLogoUrl(settings.logo_url, dataDir),
        companyDescription: settings.company_description,
        additionalInfo: settings.additional_info,
        developerFooterHtml: settings.developer_footer_html
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Update about settings
  app.put('/api/settings/about/:id', attachUser, requirePage('settings', 'templates'), async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await settingsRepository.getAboutSettingsById(id);
      if (!existing) {
        return res.status(404).json({ error: 'About settings not found' });
      }

      const sanitizedBody = sanitizeAboutSettingsBody(req.body || {});
      let logoUrl = existing.logo_url;
      if (Object.prototype.hasOwnProperty.call(req.body || {}, 'logoUrl')) {
        logoUrl = sanitizedBody.logoUrl ?? null;
        if (logoUrl !== UPLOADED_LOGO_URL) {
          deleteLogoFile(dataDir);
        }
      }
      const companyDescription = Object.prototype.hasOwnProperty.call(req.body || {}, 'companyDescription')
        ? req.body.companyDescription
        : existing.company_description;
      const additionalInfo = Object.prototype.hasOwnProperty.call(req.body || {}, 'additionalInfo')
        ? req.body.additionalInfo
        : existing.additional_info;
      const developerFooterHtml = Object.prototype.hasOwnProperty.call(req.body || {}, 'developerFooterHtml')
        ? req.body.developerFooterHtml
        : existing.developer_footer_html;

      const settings = await settingsRepository.updateAboutSettings(id, {
        logo_url: logoUrl ?? null,
        company_description: companyDescription ?? null,
        additional_info: additionalInfo ?? null,
        developer_footer_html: developerFooterHtml ?? null,
      });
      await writeAudit(req, {
        action: 'update',
        entity: 'about_settings',
        entityId: id,
        summary: 'Saved about settings',
      });
      res.json({
        id: settings.id,
        logoUrl: resolveStoredLogoUrl(settings.logo_url, dataDir),
        companyDescription: settings.company_description,
        additionalInfo: settings.additional_info,
        developerFooterHtml: settings.developer_footer_html
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Shop logo file (uploaded PNG/JPG)
  app.get('/api/settings/about/logo', attachUser, (req, res) => {
    try {
      const logo = readLogoFile(dataDir);
      if (!logo) {
        return res.status(404).json({ error: 'No logo uploaded' });
      }
      res.setHeader('Content-Type', logo.mime);
      res.setHeader('Cache-Control', 'private, max-age=60');
      res.send(logo.buffer);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/settings/about/logo', attachUser, requirePage('settings', 'templates'), async (req, res) => {
    try {
      const { buffer, mime } = parseLogoUploadBody(req.body || {});
      saveLogoFile(dataDir, buffer, mime);
      const settings = await settingsRepository.getAboutSettings();
      if (!settings) {
        return res.status(404).json({ error: 'About settings not found' });
      }
      await settingsRepository.updateAboutSettings(settings.id, {
        logo_url: UPLOADED_LOGO_URL,
      });
      await writeAudit(req, {
        action: 'update',
        entity: 'about_settings',
        entityId: settings.id,
        summary: 'Uploaded shop logo',
      });
      res.json({ logoUrl: UPLOADED_LOGO_URL });
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.delete('/api/settings/about/logo', attachUser, requirePage('settings', 'templates'), async (req, res) => {
    try {
      deleteLogoFile(dataDir);
      const settings = await settingsRepository.getAboutSettings();
      if (settings) {
        const stored = settings.logo_url;
        if (stored === UPLOADED_LOGO_URL || String(stored || '').startsWith(`${UPLOADED_LOGO_URL}?`)) {
          await settingsRepository.updateAboutSettings(settings.id, {
            logo_url: null,
          });
        }
      }
      await writeAudit(req, {
        action: 'update',
        entity: 'about_settings',
        entityId: settings?.id,
        summary: 'Removed shop logo',
      });
      res.json({ logoUrl: null });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  /** Probe FBR DI gateway with form values or saved Settings token/NTN. */
  app.post('/api/settings/fbr-test', attachUser, requirePage('settings'), async (req, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      let savedFbr = {};
      const settings = await settingsRepository.getInvoiceSettings();
      if (settings?.template_config) {
        try {
          const tpl = JSON.parse(settings.template_config);
          savedFbr = tpl?.fbr && typeof tpl.fbr === 'object' ? tpl.fbr : {};
        } catch {
          savedFbr = {};
        }
      }
      const fbr = mergeFbrConfig({
        ...savedFbr,
        enabled: true,
        ...(body.environment != null ? { environment: body.environment } : {}),
        ...(body.apiToken != null ? { apiToken: body.apiToken } : {}),
        ...(body.sellerNTNCNIC != null || body.sellerNtn != null
          ? { sellerNTNCNIC: body.sellerNTNCNIC ?? body.sellerNtn }
          : {}),
        ...(body.sellerProvince != null ? { sellerProvince: body.sellerProvince } : {}),
        ...(body.scenarioId != null ? { scenarioId: body.scenarioId } : {}),
      });
      const result = await testFbrConnection({ fbr });
      if (!result.ok) {
        return res.status(400).json({
          ok: false,
          error: result.error || 'FBR connection failed',
          httpStatus: result.httpStatus,
          environment: result.environment,
        });
      }
      res.json({
        ok: true,
        message: result.message,
        httpStatus: result.httpStatus,
        environment: result.environment,
      });
    } catch (error) {
      res.status(500).json({ error: error.message || 'FBR test failed' });
    }
  });

}
