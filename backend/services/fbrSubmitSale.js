/**
 * After a local sale is saved: post to FBR when Settings → FBR is ready.
 * Never rolls back stock; updates fbr_* columns on the invoice row.
 */
import {
  buildFbrSalePayload,
  fbrConfigFromTemplate,
  isFbrReady,
  mergeFbrConfig,
  postFbrInvoice,
} from './fbrDigitalInvoice.js';

function nowSqlText() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * @param {object} deps
 * @param {import('@prisma/client').PrismaClient} deps.prisma
 * @param {() => Promise<object>} deps.getTemplateConfig
 * @param {() => Promise<object|null>} deps.getInvoiceSettings
 */
export function createFbrSubmitSale({ prisma, getTemplateConfig, getInvoiceSettings }) {
  async function markInvoiceFbr(id, patch) {
    const data = {
      fbr_status: patch.status,
    };
    if ('fbrInvoiceNumber' in patch) {
      data.fbr_invoice_number = patch.fbrInvoiceNumber || null;
    }
    if (patch.submittedAt) data.fbr_submitted_at = patch.submittedAt;
    if (patch.error != null) data.fbr_last_error = String(patch.error).slice(0, 500);
    if (patch.raw != null) data.fbr_response = JSON.stringify(patch.raw).slice(0, 8000);
    await prisma.invoices.update({ where: { id }, data });
  }

  /**
   * @param {object} invoiceRow - DB invoice row (or mapped)
   * @returns {Promise<{ invoice: object, fbr: object }>}
   */
  async function submitInvoiceToFbr(invoiceRow) {
    const tpl = await getTemplateConfig();
    const fbr = fbrConfigFromTemplate(tpl);
    const settings = (await getInvoiceSettings()) || {};

    if (!fbr.enabled) {
      await markInvoiceFbr(invoiceRow.id, { status: 'skipped', error: '', fbrInvoiceNumber: null });
      const fresh = await prisma.invoices.findUnique({ where: { id: invoiceRow.id } });
      return { invoice: fresh, fbr: { status: 'skipped', skipped: true } };
    }

    if (!isFbrReady(fbr)) {
      await markInvoiceFbr(invoiceRow.id, {
        status: 'pending',
        error: 'FBR on but token/NTN incomplete — fill Settings, then retry',
        fbrInvoiceNumber: null,
      });
      const fresh = await prisma.invoices.findUnique({ where: { id: invoiceRow.id } });
      return {
        invoice: fresh,
        fbr: {
          status: 'pending',
          ok: false,
          error: 'FBR on but token/NTN incomplete',
          blockSaleOnFailure: fbr.blockSaleOnFailure,
        },
      };
    }

    let items = [];
    try {
      items = JSON.parse(invoiceRow.items || '[]');
    } catch {
      items = [];
    }

    const payload = buildFbrSalePayload({
      invoice: invoiceRow,
      items,
      settings: {
        companyName: settings.company_name || settings.companyName,
        address: settings.address,
      },
      fbr,
      taxRatePercent: Number(tpl.taxRatePercent) || 18,
    });

    await markInvoiceFbr(invoiceRow.id, { status: 'pending', error: '', fbrInvoiceNumber: null });

    const result = await postFbrInvoice({ fbr, payload });

    if (result.skipped) {
      await markInvoiceFbr(invoiceRow.id, {
        status: 'skipped',
        error: result.error || '',
        fbrInvoiceNumber: null,
        raw: result.raw,
      });
    } else if (result.ok) {
      await markInvoiceFbr(invoiceRow.id, {
        status: 'submitted',
        fbrInvoiceNumber: result.fbrInvoiceNumber,
        submittedAt: nowSqlText(),
        error: '',
        raw: result.raw,
      });
    } else {
      await markInvoiceFbr(invoiceRow.id, {
        status: 'failed',
        fbrInvoiceNumber: result.fbrInvoiceNumber || null,
        error: result.error || 'FBR post failed',
        raw: result.raw,
      });
    }

    const fresh = await prisma.invoices.findUnique({ where: { id: invoiceRow.id } });
    return {
      invoice: fresh,
      fbr: {
        ...result,
        blockSaleOnFailure: mergeFbrConfig(fbr).blockSaleOnFailure,
      },
    };
  }

  return { submitInvoiceToFbr, markInvoiceFbr };
}
