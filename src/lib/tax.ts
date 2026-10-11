function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function clampRate(raw: number | null | undefined): number {
  return Math.max(0, Math.min(100, Number(raw) || 0));
}

export type LineTaxSplit = {
  /** Amount excluding tax (stored as line.total on purchases). */
  net: number;
  tax: number;
  inclusive: boolean;
};

/** Split a line amount into net + tax. Inclusive extracts GST from the typed amount. */
export function lineTaxSplit(
  lineAmount: number,
  taxRatePercent?: number | null,
  opts?: { inclusive?: boolean; explicitTax?: number | null }
): LineTaxSplit {
  const gross = Math.max(0, Number(lineAmount) || 0);
  const rate = clampRate(taxRatePercent);
  if (rate > 0 && gross > 0) {
    if (opts?.inclusive) {
      const tax = round2((gross * rate) / (100 + rate));
      return { net: round2(gross - tax), tax, inclusive: true };
    }
    return { net: gross, tax: round2((gross * rate) / 100), inclusive: false };
  }
  const explicit = opts?.explicitTax;
  if (explicit != null && Number.isFinite(Number(explicit))) {
    return { net: gross, tax: Math.max(0, round2(explicit)), inclusive: false };
  }
  return { net: gross, tax: 0, inclusive: false };
}

/** Exclusive tax on a purchase/sale line from rate or explicit amount. */
export function lineExclusiveTax(
  lineAmount: number,
  taxRatePercent?: number | null,
  taxAmount?: number | null
): number {
  return lineTaxSplit(lineAmount, taxRatePercent, { inclusive: false, explicitTax: taxAmount }).tax;
}

/** Trade price stored on the item master / batch (always ex-tax). */
export function exTaxUnitPrice(
  tradePrice: number,
  taxRatePercent?: number | null,
  inclusive?: boolean
): number {
  const tp = Math.max(0, Number(tradePrice) || 0);
  const rate = clampRate(taxRatePercent);
  if (!inclusive || !(rate > 0) || !(tp > 0)) return tp;
  return round2((tp * 100) / (100 + rate));
}

/** Credit GST for a return line from the original purchase line tax. */
export function proportionalLineTax(
  purchaseLine: { total?: number; tax?: number | null } | null | undefined,
  returnLineTotal: number
): number {
  const pTax = Math.max(0, Number(purchaseLine?.tax) || 0);
  const pTotal = Math.max(0, Number(purchaseLine?.total) || 0);
  const refund = Math.max(0, Number(returnLineTotal) || 0);
  if (pTax <= 0 || pTotal <= 0 || refund <= 0) return 0;
  return Math.round((refund / pTotal) * pTax * 100) / 100;
}

export type BillTaxInput = {
  subtotal: number;
  discount: number;
  taxEnabled?: boolean;
  taxRatePercent?: number;
  /** MRP already includes tax — extract instead of adding on top. */
  taxInclusive?: boolean;
};

export type BillTaxResult = {
  taxable: number;
  tax: number;
  taxRatePercent: number;
  total: number;
  /** Sales ex-tax (profit base). Inclusive: taxable − tax. */
  netExTax: number;
  inclusive: boolean;
  mixedRates: boolean;
};

export function computeBillTax(input: BillTaxInput): BillTaxResult {
  const subtotal = Math.max(0, Number(input.subtotal) || 0);
  const discount = Math.max(0, Number(input.discount) || 0);
  const taxable = Math.max(0, round2(subtotal - discount));
  const enabled = Boolean(input.taxEnabled);
  const inclusive = enabled && Boolean(input.taxInclusive);
  const rate = enabled ? clampRate(input.taxRatePercent) : 0;
  if (!enabled || !(rate > 0) || !(taxable > 0)) {
    return {
      taxable,
      tax: 0,
      taxRatePercent: rate,
      total: taxable,
      netExTax: taxable,
      inclusive: false,
      mixedRates: false,
    };
  }
  if (inclusive) {
    const tax = round2((taxable * rate) / (100 + rate));
    return {
      taxable,
      tax,
      taxRatePercent: rate,
      total: taxable,
      netExTax: round2(taxable - tax),
      inclusive: true,
      mixedRates: false,
    };
  }
  const tax = round2((taxable * rate) / 100);
  return {
    taxable,
    tax,
    taxRatePercent: rate,
    total: round2(taxable + tax),
    netExTax: taxable,
    inclusive: false,
    mixedRates: false,
  };
}

export type SaleTaxLine = {
  total: number;
  discount?: number;
  /** null/omit = shop default; 0 = exempt. */
  taxRatePercent?: number | null;
};

export function resolveSaleLineRate(
  lineRate: number | null | undefined,
  defaultRate: number
): number {
  if (lineRate != null && Number.isFinite(Number(lineRate))) {
    return clampRate(lineRate);
  }
  return clampRate(defaultRate);
}

export type SaleBillTaxResult = BillTaxResult & {
  lineTaxes: number[];
  resolvedRates: number[];
};

/** Per-line sale tax (shop default, product/line override, optional inclusive). */
export function computeSaleBillTax(input: {
  lines: SaleTaxLine[];
  /** Bill-level discount used only when lines have no line discounts. */
  discount?: number;
  taxEnabled?: boolean;
  taxRatePercent?: number;
  taxInclusive?: boolean;
}): SaleBillTaxResult {
  const lines = Array.isArray(input.lines) ? input.lines : [];
  const subtotal = round2(lines.reduce((s, l) => s + Math.max(0, Number(l.total) || 0), 0));
  const lineDiscSum = round2(lines.reduce((s, l) => s + Math.max(0, Number(l.discount) || 0), 0));
  const billDisc = Math.max(0, Number(input.discount) || 0);
  const extraDisc = lineDiscSum > 0.001 ? 0 : Math.min(billDisc, subtotal);
  const enabled = Boolean(input.taxEnabled);
  const defaultRate = enabled ? clampRate(input.taxRatePercent) : 0;
  const inclusive = enabled && Boolean(input.taxInclusive);

  let allocated = 0;
  const nets = lines.map((l, i) => {
    const gross = Math.max(0, Number(l.total) || 0);
    const ownDisc = Math.max(0, Number(l.discount) || 0);
    let extra = 0;
    if (extraDisc > 0.001 && subtotal > 0.001) {
      extra =
        i === lines.length - 1
          ? round2(extraDisc - allocated)
          : round2((extraDisc * gross) / subtotal);
      allocated += extra;
    }
    return Math.max(0, round2(gross - ownDisc - extra));
  });

  const taxable = round2(nets.reduce((s, n) => s + n, 0));
  const zeros = lines.map(() => 0);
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

  const resolvedRates = lines.map((l) => resolveSaleLineRate(l.taxRatePercent, defaultRate));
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

/** Receipt / POS caption: `GST (18%)` or `GST (incl.)` / mixed rates omit a single %. */
export function saleTaxCaption(
  taxLabel: string,
  opts?: {
    shopRate?: number;
    inclusive?: boolean;
    mixedRates?: boolean;
    items?: Array<{ taxRatePercent?: number | null }>;
  }
): string {
  const label = (taxLabel || 'VAT').trim() || 'VAT';
  const fromItems = (opts?.items || [])
    .map((i) => Number(i.taxRatePercent))
    .filter((n) => Number.isFinite(n) && n >= 0);
  const unique = [...new Set(fromItems)];
  const mixed = Boolean(opts?.mixedRates) || unique.length > 1;
  const rate = mixed
    ? 0
    : unique.length === 1
      ? unique[0]
      : clampRate(opts?.shopRate);
  const bits: string[] = [];
  if (!mixed && rate > 0) bits.push(`${rate}%`);
  if (opts?.inclusive) bits.push('incl.');
  return bits.length ? `${label} (${bits.join(' ')})` : label;
}

export function isTaxInvoice(taxAmount?: number | null, taxEnabled?: boolean): boolean {
  return (Number(taxAmount) || 0) > 0.0001 || Boolean(taxEnabled);
}

/** Share of invoice tax for returned item lines (gross, before bill discount). */
/** True when bill total already includes tax (MRP-inclusive), not added on top. */
export function invoiceLooksInclusive(invoice: {
  tax?: number | null;
  subtotal?: number | null;
  discount?: number | null;
  total?: number | null;
} | null | undefined): boolean {
  const tax = Number(invoice?.tax) || 0;
  if (!(tax > 0.001)) return false;
  const sub = Math.max(0, Number(invoice?.subtotal) || 0);
  const disc = Math.max(0, Number(invoice?.discount) || 0);
  const total = Number(invoice?.total) || 0;
  const taxable = Math.max(0, Math.round((sub - disc) * 100) / 100);
  const exclusiveTotal = Math.round((taxable + tax) * 100) / 100;
  return Math.abs(total - taxable) < 0.06 && Math.abs(total - exclusiveTotal) > 0.05;
}

export function proportionalReturnTax(
  invoice: { subtotal?: number; discount?: number; tax?: number | null },
  refundItemsTotal: number
): number {
  const tax = Math.max(0, Number(invoice.tax) || 0);
  if (tax <= 0) return 0;
  const sub = Math.max(0, Number(invoice.subtotal) || 0);
  if (sub <= 0) return 0;
  const refund = Math.max(0, Number(refundItemsTotal) || 0);
  return Math.round((refund / sub) * tax * 100) / 100;
}

/** Prorate invoice/purchase bill discount onto a return's gross item amount. */
export function prorateBillDiscount(
  billSubtotal: number,
  billDiscount: number,
  returnGross: number,
  priorDiscount = 0
): number {
  const sub = Math.max(0, Number(billSubtotal) || 0);
  const disc = Math.max(0, Number(billDiscount) || 0);
  const gross = Math.max(0, Number(returnGross) || 0);
  const prior = Math.max(0, Number(priorDiscount) || 0);
  if (sub <= 0.001 || disc <= 0 || gross <= 0) return 0;
  let share = Math.round(disc * (gross / sub) * 100) / 100;
  share = Math.min(share, Math.max(0, Math.round((disc - prior) * 100) / 100));
  return Math.min(share, gross);
}

/** Share of original line discount for a partial return qty. */
export function proportionalLineDiscount(
  soldLine: { quantity?: number; discount?: number | null } | null | undefined,
  returnQty: number
): number {
  const soldDisc = Math.max(0, Number(soldLine?.discount) || 0);
  const soldQty = Math.max(0, Number(soldLine?.quantity) || 0);
  const qty = Math.max(0, Number(returnQty) || 0);
  if (soldDisc <= 0 || soldQty <= 0 || qty <= 0) return 0;
  return Math.round((qty / soldQty) * soldDisc * 100) / 100;
}
