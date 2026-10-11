/**
 * FBR Digital Invoicing (DI API v1.12) — real PostInvoice client.
 * Token / NTN come from Settings (templateConfig.fbr). No token → skip.
 *
 * Sandbox:  https://gw.fbr.gov.pk/di_data/v1/di/postinvoicedata_sb
 * Production: https://gw.fbr.gov.pk/di_data/v1/di/postinvoicedata
 */

export const FBR_URLS = {
  sandbox: 'https://gw.fbr.gov.pk/di_data/v1/di/postinvoicedata_sb',
  production: 'https://gw.fbr.gov.pk/di_data/v1/di/postinvoicedata',
};

export const DEFAULT_FBR_CONFIG = {
  enabled: false,
  environment: 'sandbox',
  apiToken: '',
  sellerNTNCNIC: '',
  sellerProvince: 'Punjab',
  saleType: 'Goods at standard rate (default)',
  defaultHsCode: '3004.9099',
  defaultUom: 'Numbers, pieces, units',
  /** Sandbox scenario id (required by FBR sandbox). */
  scenarioId: 'SN001',
  /** When true, sale create returns 502 if FBR post fails (default: save bill, mark pending). */
  blockSaleOnFailure: false,
};

/**
 * @param {unknown} partial
 * @returns {typeof DEFAULT_FBR_CONFIG}
 */
export function mergeFbrConfig(partial) {
  const p = partial && typeof partial === 'object' ? partial : {};
  const env = String(p.environment || DEFAULT_FBR_CONFIG.environment).toLowerCase();
  return {
    enabled: Boolean(p.enabled),
    environment: env === 'production' ? 'production' : 'sandbox',
    apiToken: String(p.apiToken ?? p.token ?? '').trim(),
    sellerNTNCNIC: String(p.sellerNTNCNIC ?? p.sellerNtn ?? '').replace(/\D/g, ''),
    sellerProvince: String(p.sellerProvince || DEFAULT_FBR_CONFIG.sellerProvince).trim() || 'Punjab',
    saleType: String(p.saleType || DEFAULT_FBR_CONFIG.saleType).trim() || DEFAULT_FBR_CONFIG.saleType,
    defaultHsCode:
      String(p.defaultHsCode || DEFAULT_FBR_CONFIG.defaultHsCode).trim() || DEFAULT_FBR_CONFIG.defaultHsCode,
    defaultUom:
      String(p.defaultUom || DEFAULT_FBR_CONFIG.defaultUom).trim() || DEFAULT_FBR_CONFIG.defaultUom,
    scenarioId: String(p.scenarioId || DEFAULT_FBR_CONFIG.scenarioId).trim() || 'SN001',
    blockSaleOnFailure: Boolean(p.blockSaleOnFailure),
  };
}

export function fbrConfigFromTemplate(templateConfig) {
  const tpl = templateConfig && typeof templateConfig === 'object' ? templateConfig : {};
  return mergeFbrConfig(tpl.fbr);
}

export function isFbrReady(fbr) {
  const cfg = mergeFbrConfig(fbr);
  return Boolean(cfg.enabled && cfg.apiToken && cfg.sellerNTNCNIC.length >= 7);
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function invoiceDateOnly(createdAt) {
  const s = String(createdAt || new Date().toISOString()).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : new Date().toISOString().slice(0, 10);
}

function taxRateLabel(percent) {
  const n = Number(percent);
  if (!Number.isFinite(n) || n <= 0) return '18%';
  const t = Math.round(n * 100) / 100;
  return `${t}%`;
}

/**
 * Build DI v1.12 sale payload from a local invoice + shop settings.
 * @param {object} opts
 */
export function buildFbrSalePayload({
  invoice,
  items,
  settings,
  fbr,
  taxRatePercent = 18,
}) {
  const cfg = mergeFbrConfig(fbr);
  const companyName = String(settings?.companyName || settings?.company_name || 'Shop').trim();
  const address = String(settings?.address || '').trim() || 'Pakistan';
  const buyerName = String(invoice.customer_name || invoice.customerName || 'Walk-in Customer').trim();
  const lines = Array.isArray(items) ? items : [];

  const invoiceTax = round2(invoice.tax);
  const invoiceDiscount = round2(invoice.discount);
  const invoiceSubtotal = round2(invoice.subtotal);
  const rateLabel = taxRateLabel(taxRatePercent);

  // Exclusive: line `total` is already ex-tax. Inclusive: tax is inside gross → extract.
  const looksInclusive =
    invoiceTax > 0.001 &&
    Math.abs(round2(invoice.total) - round2(Math.max(0, invoiceSubtotal - invoiceDiscount))) < 0.06;

  const fbrItems = lines.map((item) => {
    const qty = Math.max(0.0001, Number(item.quantity) || 0);
    const gross = round2(item.total ?? qty * (Number(item.sellingPrice) || 0));
    const lineDisc = round2(item.discount);
    const lineTax = round2(item.tax);
    const netAfterDisc = round2(Math.max(0, gross - lineDisc));
    const excl = looksInclusive
      ? round2(Math.max(0, netAfterDisc - lineTax))
      : netAfterDisc;
    const lineRate =
      Number(item.taxRatePercent) > 0 ? taxRateLabel(item.taxRatePercent) : rateLabel;
    const hs = String(item.hsCode || item.hs_code || cfg.defaultHsCode).trim() || cfg.defaultHsCode;
    return {
      hsCode: hs.includes('.') ? hs : hs.length === 8 ? `${hs.slice(0, 4)}.${hs.slice(4)}` : hs,
      productDescription: String(item.productName || item.product_name || 'Item').slice(0, 200),
      rate: lineRate,
      uoM: cfg.defaultUom,
      quantity: round2(qty),
      totalValues: 0,
      valueSalesExcludingST: excl,
      fixedNotifiedValueOrRetailPrice: 0,
      salesTaxApplicable: lineTax > 0 ? lineTax : 0,
      salesTaxWithheldAtSource: 0,
      extraTax: 0,
      furtherTax: 0,
      sroScheduleNo: '',
      fedPayable: 0,
      discount: lineDisc,
      saleType: cfg.saleType,
      sroItemSerialNo: '',
    };
  });

  // If line tax missing but bill has tax, put tax on first line for FBR shape.
  if (invoiceTax > 0.001 && fbrItems.length && fbrItems.every((i) => !i.salesTaxApplicable)) {
    fbrItems[0].salesTaxApplicable = invoiceTax;
    const billNet = round2(Math.max(0, invoiceSubtotal - invoiceDiscount));
    fbrItems[0].valueSalesExcludingST = looksInclusive
      ? round2(Math.max(0, billNet - invoiceTax))
      : billNet;
  }

  const payload = {
    invoiceType: 'Sale Invoice',
    invoiceDate: invoiceDateOnly(invoice.created_at || invoice.createdAt),
    sellerNTNCNIC: cfg.sellerNTNCNIC,
    sellerBusinessName: companyName.slice(0, 100),
    sellerProvince: cfg.sellerProvince,
    sellerAddress: address.slice(0, 200),
    buyerNTNCNIC: '',
    buyerBusinessName: buyerName.slice(0, 100),
    buyerProvince: cfg.sellerProvince,
    buyerAddress: 'Pakistan',
    buyerRegistrationType: 'Unregistered',
    invoiceRefNo: String(invoice.invoice_number || invoice.invoiceNumber || ''),
    items: fbrItems,
  };

  if (cfg.environment === 'sandbox') {
    payload.scenarioId = cfg.scenarioId;
  }

  return payload;
}

/**
 * Pull FBR invoice / tracking number from varied response shapes.
 * @param {unknown} body
 */
export function extractFbrInvoiceNumber(body) {
  if (body == null) return '';
  if (typeof body === 'string') {
    const t = body.trim();
    if (/^[A-Za-z0-9-]{10,40}$/.test(t)) return t;
    try {
      return extractFbrInvoiceNumber(JSON.parse(t));
    } catch {
      return '';
    }
  }
  if (typeof body !== 'object') return '';
  const o = /** @type {Record<string, unknown>} */ (body);
  const direct =
    o.invoiceNumber ||
    o.InvoiceNumber ||
    o.fbrInvoiceNumber ||
    o.FBRInvoiceNumber ||
    o.invoiceNo ||
    o.InvoiceNo ||
    o.trackingNumber ||
    o.TrackingNumber;
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  if (typeof direct === 'number') return String(direct);

  for (const key of ['data', 'result', 'response', 'validationResponse']) {
    const nested = o[key];
    if (nested && typeof nested === 'object') {
      const fromNested = extractFbrInvoiceNumber(nested);
      if (fromNested) return fromNested;
      if (Array.isArray(nested)) {
        for (const row of nested) {
          const n = extractFbrInvoiceNumber(row);
          if (n) return n;
        }
      }
    }
  }
  return '';
}

/**
 * POST sale to FBR. Returns { ok, fbrInvoiceNumber, status, error, raw }.
 * @param {object} opts
 * @param {typeof DEFAULT_FBR_CONFIG} opts.fbr
 * @param {object} opts.payload
 * @param {typeof fetch} [opts.fetchImpl]
 */
export async function postFbrInvoice({ fbr, payload, fetchImpl = fetch }) {
  const cfg = mergeFbrConfig(fbr);
  if (!cfg.enabled) {
    return { ok: false, skipped: true, status: 'skipped', error: 'FBR disabled', fbrInvoiceNumber: '' };
  }
  if (!cfg.apiToken) {
    return { ok: false, skipped: true, status: 'skipped', error: 'FBR API token missing', fbrInvoiceNumber: '' };
  }
  if (cfg.sellerNTNCNIC.length < 7) {
    return {
      ok: false,
      skipped: true,
      status: 'skipped',
      error: 'Seller NTN/CNIC missing (min 7 digits)',
      fbrInvoiceNumber: '',
    };
  }

  const url = FBR_URLS[cfg.environment] || FBR_URLS.sandbox;
  let response;
  let text = '';
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });
    text = await response.text();
  } catch (err) {
    return {
      ok: false,
      status: 'failed',
      error: `Network error: ${err?.message || err}`,
      fbrInvoiceNumber: '',
      raw: null,
    };
  }

  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { rawText: text };
  }

  const fbrInvoiceNumber = extractFbrInvoiceNumber(body);
  if (response.ok && fbrInvoiceNumber) {
    return {
      ok: true,
      status: 'submitted',
      fbrInvoiceNumber,
      error: '',
      raw: body,
      httpStatus: response.status,
    };
  }

  const errMsg =
    (body && typeof body === 'object' && (body.message || body.error || body.Error || body.status)) ||
    text.slice(0, 400) ||
    `HTTP ${response.status}`;
  return {
    ok: false,
    status: response.ok && !fbrInvoiceNumber ? 'failed' : 'failed',
    fbrInvoiceNumber: fbrInvoiceNumber || '',
    error: String(errMsg).slice(0, 500),
    raw: body,
    httpStatus: response.status,
  };
}

/**
 * Probe FBR DI gateway with current token/NTN (does not create a sale).
 * 401/403 → bad token; any other HTTP response → gateway reachable + auth accepted.
 * @param {object} opts
 * @param {typeof DEFAULT_FBR_CONFIG | object} opts.fbr
 * @param {typeof fetch} [opts.fetchImpl]
 */
export async function testFbrConnection({ fbr, fetchImpl = fetch }) {
  const cfg = mergeFbrConfig(fbr);
  if (!cfg.apiToken) {
    return { ok: false, error: 'API token required' };
  }
  if (cfg.sellerNTNCNIC.length < 7) {
    return { ok: false, error: 'Seller NTN/CNIC required (min 7 digits)' };
  }

  const url = FBR_URLS[cfg.environment] || FBR_URLS.sandbox;
  const probe = {
    invoiceType: 'Sale Invoice',
    invoiceDate: new Date().toISOString().slice(0, 10),
    sellerNTNCNIC: cfg.sellerNTNCNIC,
    sellerBusinessName: 'CONNECTION TEST',
    sellerProvince: cfg.sellerProvince,
    sellerAddress: 'Test',
    buyerBusinessName: 'Walk-in Customer',
    buyerProvince: cfg.sellerProvince,
    buyerAddress: 'Pakistan',
    invoiceRefNo: '',
    items: [],
  };
  if (cfg.environment === 'sandbox') {
    probe.scenarioId = cfg.scenarioId;
  }

  let response;
  let text = '';
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.apiToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(probe),
    });
    text = await response.text();
  } catch (err) {
    return {
      ok: false,
      error: `Cannot reach FBR: ${err?.message || err}`,
      environment: cfg.environment,
    };
  }

  if (response.status === 401 || response.status === 403) {
    return {
      ok: false,
      error: 'Token rejected by FBR (unauthorized). Check the API token.',
      httpStatus: response.status,
      environment: cfg.environment,
    };
  }

  return {
    ok: true,
    message: `FBR ${cfg.environment} reachable (HTTP ${response.status}). Token accepted by gateway.`,
    httpStatus: response.status,
    environment: cfg.environment,
    detail: String(text || '').slice(0, 200),
  };
}
