/** Shared helpers for computed reports (shop TZ, returns tax, line COGS/qty). */

import { resolveUnitsPerPack, saleQtyToTablets, pickSaleUnit } from './looseStock.js';

export function proportionalReturnTax(invoice, refundItemsTotal) {
  const tax = Math.max(0, Number(invoice?.tax) || 0);
  if (tax <= 0) return 0;
  // Allocate by gross line share of bill subtotal so bill-level discount does not
  // inflate the returned tax above the original invoice tax.
  const sub = Math.max(0, Number(invoice?.subtotal) || 0);
  if (sub <= 0) return 0;
  const refund = Math.max(0, Number(refundItemsTotal) || 0);
  return Math.round((refund / sub) * tax * 100) / 100;
}

/**
 * Prorate original bill discount onto a return's gross item amount
 * (same rule as purchase returns). Caps at remaining unreturned discount.
 */
export function prorateBillDiscount(billSubtotal, billDiscount, returnGross, priorDiscount = 0) {
  const sub = Math.max(0, Number(billSubtotal) || 0);
  const disc = Math.max(0, Number(billDiscount) || 0);
  const gross = Math.max(0, Number(returnGross) || 0);
  const prior = Math.max(0, Number(priorDiscount) || 0);
  if (sub <= 0.001 || disc <= 0 || gross <= 0) return 0;
  let share = Math.round(disc * (gross / sub) * 100) / 100;
  share = Math.min(share, Math.max(0, Math.round((disc - prior) * 100) / 100));
  return Math.min(share, gross);
}

/** Share of original sale-line discount for a partial return qty. */
export function proportionalLineDiscount(soldLine, returnQty) {
  const soldDisc = Math.max(0, Number(soldLine?.discount) || 0);
  const soldQty = Math.max(0, Number(soldLine?.quantity) || 0);
  const qty = Math.max(0, Number(returnQty) || 0);
  if (soldDisc <= 0 || soldQty <= 0 || qty <= 0) return 0;
  return Math.round((qty / soldQty) * soldDisc * 100) / 100;
}

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function clampRate(raw) {
  return Math.max(0, Math.min(100, Number(raw) || 0));
}

/** Split a line amount into net + tax. Inclusive extracts GST from the typed amount. */
export function lineTaxSplit(lineAmount, taxRatePercent, opts = {}) {
  const gross = Math.max(0, Number(lineAmount) || 0);
  const rate = clampRate(taxRatePercent);
  if (rate > 0 && gross > 0) {
    if (opts.inclusive) {
      const tax = round2((gross * rate) / (100 + rate));
      return { net: round2(gross - tax), tax, inclusive: true };
    }
    return { net: gross, tax: round2((gross * rate) / 100), inclusive: false };
  }
  if (opts.explicitTax != null && Number.isFinite(Number(opts.explicitTax))) {
    return { net: gross, tax: Math.max(0, round2(opts.explicitTax)), inclusive: false };
  }
  return { net: gross, tax: 0, inclusive: false };
}

/** Exclusive tax on a purchase line from rate or explicit amount. */
export function lineExclusiveTax(lineAmount, taxRatePercent, taxAmount) {
  return lineTaxSplit(lineAmount, taxRatePercent, { inclusive: false, explicitTax: taxAmount }).tax;
}

/** Trade price stored on the item master / batch (always ex-tax). */
export function exTaxUnitPrice(tradePrice, taxRatePercent, inclusive) {
  const tp = Math.max(0, Number(tradePrice) || 0);
  const rate = clampRate(taxRatePercent);
  if (!inclusive || !(rate > 0) || !(tp > 0)) return tp;
  return round2((tp * 100) / (100 + rate));
}

export function resolveSaleLineRate(lineRate, defaultRate) {
  if (lineRate != null && Number.isFinite(Number(lineRate))) {
    return clampRate(lineRate);
  }
  return clampRate(defaultRate);
}

/** Product master sale tax % (null = shop default). */
export function productSaleTaxRate(productRow) {
  const raw = productRow?.tax_rate_percent;
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? clampRate(n) : null;
}

/** Per-line sale tax (shop default, product/line override, optional inclusive). */
export function computeSaleBillTax({
  lines = [],
  discount = 0,
  taxEnabled = false,
  taxRatePercent = 0,
  taxInclusive = false,
} = {}) {
  const list = Array.isArray(lines) ? lines : [];
  const subtotal = round2(list.reduce((s, l) => s + Math.max(0, Number(l.total) || 0), 0));
  const lineDiscSum = round2(list.reduce((s, l) => s + Math.max(0, Number(l.discount) || 0), 0));
  const billDisc = Math.max(0, Number(discount) || 0);
  const extraDisc = lineDiscSum > 0.001 ? 0 : Math.min(billDisc, subtotal);
  const enabled = Boolean(taxEnabled);
  const defaultRate = enabled ? clampRate(taxRatePercent) : 0;
  const inclusive = enabled && Boolean(taxInclusive);

  let allocated = 0;
  const nets = list.map((l, i) => {
    const gross = Math.max(0, Number(l.total) || 0);
    const ownDisc = Math.max(0, Number(l.discount) || 0);
    let extra = 0;
    if (extraDisc > 0.001 && subtotal > 0.001) {
      extra =
        i === list.length - 1
          ? round2(extraDisc - allocated)
          : round2((extraDisc * gross) / subtotal);
      allocated += extra;
    }
    return Math.max(0, round2(gross - ownDisc - extra));
  });

  const taxable = round2(nets.reduce((s, n) => s + n, 0));
  const zeros = list.map(() => 0);
  if (!enabled) {
    return {
      taxable,
      tax: 0,
      taxRatePercent: 0,
      total: taxable,
      netExTax: taxable,
      inclusive: false,
      mixedRates: false,
      lineTaxes: zeros,
      resolvedRates: zeros,
    };
  }

  const resolvedRates = list.map((l) => resolveSaleLineRate(l.taxRatePercent, defaultRate));
  const mixedRates = new Set(resolvedRates).size > 1;
  const lineTaxes = nets.map((net, i) => {
    const rate = resolvedRates[i];
    if (!(rate > 0) || !(net > 0)) return 0;
    if (inclusive) return round2((net * rate) / (100 + rate));
    return round2((net * rate) / 100);
  });
  const tax = round2(lineTaxes.reduce((s, t) => s + t, 0));
  const displayRate = mixedRates ? 0 : resolvedRates[0] ?? defaultRate;
  return {
    taxable,
    tax,
    taxRatePercent: displayRate,
    total: inclusive ? taxable : round2(taxable + tax),
    netExTax: inclusive ? round2(taxable - tax) : taxable,
    inclusive,
    mixedRates,
    lineTaxes,
    resolvedRates,
  };
}

/** Stamp resolved rate + tax onto sale lines and return bill tax totals. */
export function applyShopSaleTax(items, tpl, extraDiscount) {
  const list = Array.isArray(items) ? items : [];
  const result = computeSaleBillTax({
    lines: list.map((it) => ({
      total: Number(it.total) || 0,
      discount: Number(it.discount) || 0,
      taxRatePercent: it.taxRatePercent,
    })),
    discount: extraDiscount,
    taxEnabled: Boolean(tpl?.taxEnabled),
    taxRatePercent: Number(tpl?.taxRatePercent) || 0,
    taxInclusive: Boolean(tpl?.taxInclusive),
  });
  const stamped = list.map((it, i) => {
    if (!tpl?.taxEnabled) {
      const next = { ...it };
      delete next.tax;
      delete next.taxRatePercent;
      return next;
    }
    return {
      ...it,
      taxRatePercent: result.resolvedRates[i],
      tax: result.lineTaxes[i],
    };
  });
  return { ...result, items: stamped };
}

/** Credit GST for a return line from the original purchase line tax. */
export function proportionalLineTax(purchaseLine, returnLineTotal) {
  const pTax = Math.max(0, Number(purchaseLine?.tax) || 0);
  const pTotal = Math.max(0, Number(purchaseLine?.total) || 0);
  const refund = Math.max(0, Number(returnLineTotal) || 0);
  if (pTax <= 0 || pTotal <= 0 || refund <= 0) return 0;
  return Math.round((refund / pTotal) * pTax * 100) / 100;
}

/** Return items after discount, excluding tax (same basis as invoiceSalesExTax). */
export function saleReturnNetItems(ret) {
  const subtotal = Math.max(0, Number(ret?.subtotal) || Number(ret?.total) || 0);
  const discount = Math.max(0, Number(ret?.discount) || 0);
  return Math.max(0, Math.round((subtotal - discount) * 100) / 100);
}

/** True when bill total already includes tax (MRP-inclusive), not added on top. */
export function invoiceLooksInclusive(invoice) {
  const tax = Number(invoice?.tax) || 0;
  if (!(tax > 0.001)) return false;
  const sub = Math.max(0, Number(invoice?.subtotal) || 0);
  const disc = Math.max(0, Number(invoice?.discount) || 0);
  const total = Number(invoice?.total) || 0;
  const taxable = Math.max(0, Math.round((sub - disc) * 100) / 100);
  const exclusiveTotal = Math.round((taxable + tax) * 100) / 100;
  return Math.abs(total - taxable) < 0.06 && Math.abs(total - exclusiveTotal) > 0.05;
}

/**
 * Invoice sales after bill discount, before tax.
 * Prefer total − tax when tax is stored; else subtotal − discount.
 */
export function invoiceSalesExTax(inv) {
  const subtotal = Math.max(0, Number(inv?.subtotal) || 0);
  const discount = Math.max(0, Number(inv?.discount) || 0);
  const fromSub = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
  const tax = Number(inv?.tax);
  const total = Number(inv?.total) || 0;
  if (Number.isFinite(tax) && tax >= 0 && inv?.tax != null && total > 0) {
    return Math.max(0, Math.round((total - tax) * 100) / 100);
  }
  if (subtotal > 0) return fromSub;
  return Math.max(0, Math.round(total * 100) / 100);
}

/** Tax collected on an invoice (stored tax, or derived from total − taxable). */
export function invoiceTaxAmount(inv) {
  const tax = Number(inv?.tax);
  if (Number.isFinite(tax) && tax >= 0 && inv?.tax != null) {
    return Math.round(tax * 100) / 100;
  }
  const subtotal = Math.max(0, Number(inv?.subtotal) || 0);
  const discount = Math.max(0, Number(inv?.discount) || 0);
  if (subtotal <= 0) return 0;
  const taxable = Math.max(0, Math.round((subtotal - discount) * 100) / 100);
  const total = Number(inv?.total) || 0;
  return Math.max(0, Math.round((total - taxable) * 100) / 100);
}

/** Gross refund amount including proportional invoice tax (legacy rows had items-only total). */
export function saleReturnGross(_unused, ret, invoiceHint = null) {
  const netItems = saleReturnNetItems(ret);
  const storedTax = Number(ret.tax);
  if (Number.isFinite(storedTax) && storedTax >= 0 && ret.tax != null) {
    return Math.round((netItems + storedTax) * 100) / 100;
  }
  let inv = invoiceHint;
  if (!inv && ret && (ret.invoice_subtotal != null || ret.invoice_tax != null)) {
    inv = {
      subtotal: ret.invoice_subtotal,
      discount: ret.invoice_discount,
      tax: ret.invoice_tax,
    };
  }
  const tax = proportionalReturnTax(inv, Math.max(0, Number(ret.subtotal) || Number(ret.total) || 0));
  // Legacy: total == subtotal (items only). If total > netItems, assume tax already baked in.
  const rawTotal = Number(ret.total) || 0;
  if (rawTotal > netItems + 0.001) return rawTotal;
  return Math.round((netItems + tax) * 100) / 100;
}

/** Purchase line stock-in qty in strip (or unit) terms, including loose tabs. */
export function purchaseLineStockQty(item) {
  const received = Number(item.receivedQty ?? item.quantity) || 0;
  const loose = Math.max(0, Number(item.looseQty) || 0);
  const pack = Number(item.unitsPerPack) || 0;
  if (pack > 1 && loose > 0) return received + loose / pack;
  return received;
}

/** Sale/return movement qty in strip (or unit) terms for stock ledger. */
export function saleLineStockQty(item, product) {
  const qty = Number(item.quantity) || 0;
  if (qty <= 0) return 0;
  const pack = resolveUnitsPerPack(product) || Number(item.unitsPerPack) || 0;
  if (pack <= 1) return qty;
  const saleUnit = pickSaleUnit(item, product);
  const tablets = saleQtyToTablets(qty, saleUnit, pack);
  return tablets / pack;
}

/** Line COGS using batch allocations when present (pack-aware). */
export function invoiceLineCogs(item) {
  const qty = Number(item.quantity) || 0;
  const cost = Number(item.costPrice) || 0;
  const pack = Number(item.unitsPerPack) || 0;
  const allocs = item.batchAllocations;
  const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  if (Array.isArray(allocs) && allocs.length) {
    if (pack > 1) {
      return round2(
        allocs.reduce((s, a) => s + (Number(a.qty) || 0) * ((Number(a.costPrice) || 0) / pack), 0)
      );
    }
    return round2(allocs.reduce((s, a) => s + (Number(a.qty) || 0) * (Number(a.costPrice) || 0), 0));
  }
  // Legacy pack/loose: stored costPrice was strip cost while qty was tablets
  const saleUnit = item.saleUnit || 'strip';
  if (pack > 1 && saleUnit === 'loose' && cost > 0) {
    const sell = Number(item.sellingPrice) || 0;
    if (sell > 0 && cost > sell * 1.5) return round2((cost / pack) * qty);
  }
  return round2(cost * qty);
}

/** Net line revenue after line discount, or legacy bill-discount share. */
export function invoiceLineNetRevenue(item, invoice) {
  const lineRev = Number(item.total) || 0;
  const lineDisc = Number(item.discount);
  let net;
  if (Number.isFinite(lineDisc) && lineDisc >= 0) {
    net = Math.max(0, Math.round((lineRev - lineDisc) * 100) / 100);
  } else {
    const invSub = Number(invoice?.subtotal) || 0;
    const invDisc = Math.max(0, Number(invoice?.discount) || 0);
    if (invSub <= 0 || invDisc <= 0) net = lineRev;
    else {
      const share = (lineRev / invSub) * invDisc;
      net = Math.round((lineRev - share) * 100) / 100;
    }
  }
  const lineTax = Number(item.tax) || 0;
  if (lineTax > 0.001 && invoiceLooksInclusive(invoice)) {
    net = Math.max(0, Math.round((net - lineTax) * 100) / 100);
  }
  return net;
}
