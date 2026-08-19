/**
 * Compact snapshots for audit meta (create/delete/sale events).
 */

function pick(obj, keys) {
  const out = {};
  for (const key of keys) {
    const v = obj?.[key];
    if (v === undefined || v === null || v === '') continue;
    out[key] = v;
  }
  return out;
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function round2(v) {
  const n = num(v);
  return n == null ? undefined : Math.round(n * 100) / 100;
}

export function productAuditMeta(row) {
  if (!row) return undefined;
  const pack = Number(row.units_per_pack ?? row.unitsPerPack) || 0;
  const pcs = num(row.stock);
  const split =
    pack > 1 && pcs != null
      ? { stock: Math.floor(pcs / pack), looseQty: Math.round((pcs % pack) * 100) / 100 }
      : { stock: pcs, looseQty: num(row.loose_qty ?? row.looseQty) };
  return pick(
    {
      name: row.name,
      sku: row.sku,
      barcode: row.barcode,
      unit: row.unit,
      company: row.company,
      category: row.category,
      stock: split.stock,
      looseQty: split.looseQty,
      costPrice: round2(row.cost_price ?? row.costPrice),
      sellingPrice: round2(row.selling_price ?? row.sellingPrice),
      wholesalePrice: round2(row.wholesale_price ?? row.wholesalePrice),
    },
    [
      'name',
      'sku',
      'barcode',
      'unit',
      'company',
      'category',
      'stock',
      'looseQty',
      'costPrice',
      'sellingPrice',
      'wholesalePrice',
    ]
  );
}

export function partyAuditMeta(row, kind = 'customer') {
  if (!row) return undefined;
  const base = {
    name: row.name,
    phone: row.phone,
    email: row.email,
    address: row.address,
    notes: row.notes,
    openingBalance: round2(row.opening_balance ?? row.openingBalance),
  };
  if (kind === 'supplier') base.company = row.company;
  return pick(base, Object.keys(base));
}

export function invoiceAuditMeta({
  invoiceNumber,
  customerName,
  paymentMethod,
  subtotal,
  discount,
  tax,
  total,
  profit,
  itemCount,
  cash,
  card,
  credit,
  notes,
}) {
  return pick(
    {
      invoiceNumber,
      customerName,
      paymentMethod,
      itemCount,
      subtotal: round2(subtotal),
      discount: round2(discount),
      tax: round2(tax),
      total: round2(total),
      profit: round2(profit),
      cash: round2(cash),
      card: round2(card),
      credit: round2(credit),
      notes,
    },
    [
      'invoiceNumber',
      'customerName',
      'paymentMethod',
      'itemCount',
      'subtotal',
      'discount',
      'tax',
      'total',
      'profit',
      'cash',
      'card',
      'credit',
      'notes',
    ]
  );
}

export function purchaseAuditMeta({
  purchaseNumber,
  supplierName,
  total,
  paidAmount,
  status,
  payMethod,
  itemCount,
  notes,
}) {
  return pick(
    {
      purchaseNumber,
      supplierName,
      itemCount,
      total: round2(total),
      paidAmount: round2(paidAmount),
      status,
      method: payMethod,
      notes,
    },
    ['purchaseNumber', 'supplierName', 'itemCount', 'total', 'paidAmount', 'status', 'method', 'notes']
  );
}

export function returnAuditMeta({
  returnNumber,
  invoiceNumber,
  customerName,
  total,
  itemCount,
  notes,
}) {
  return pick(
    {
      returnNumber,
      invoiceNumber,
      customerName,
      itemCount,
      total: round2(total),
      notes,
    },
    ['returnNumber', 'invoiceNumber', 'customerName', 'itemCount', 'total', 'notes']
  );
}

export function expenseAuditMeta(row) {
  if (!row) return undefined;
  return pick(
    {
      expenseNumber: row.expense_number || row.expenseNumber,
      category: row.category,
      description: row.description,
      amount: round2(row.amount),
      method: row.method,
      expenseDate: row.expense_date || row.expenseDate,
      notes: row.notes,
    },
    ['expenseNumber', 'category', 'description', 'amount', 'method', 'expenseDate', 'notes']
  );
}

export function quotationAuditMeta(row) {
  if (!row) return undefined;
  let itemCount;
  try {
    itemCount = JSON.parse(row.items || '[]').length;
  } catch {
    itemCount = undefined;
  }
  return pick(
    {
      quotationNumber: row.quotation_number || row.quotationNumber,
      customerName: row.customer_name || row.customerName,
      status: row.status,
      itemCount,
      subtotal: round2(row.subtotal),
      discount: round2(row.discount),
      tax: round2(row.tax),
      total: round2(row.total),
      notes: row.notes,
    },
    [
      'quotationNumber',
      'customerName',
      'status',
      'itemCount',
      'subtotal',
      'discount',
      'tax',
      'total',
      'notes',
    ]
  );
}

export function userAuditMeta(row) {
  if (!row) return undefined;
  return pick(
    {
      email: row.email,
      fullName: row.full_name || row.fullName,
      role: row.role,
    },
    ['email', 'fullName', 'role']
  );
}

export function paymentAuditMeta({
  paymentNumber,
  partyName,
  amount,
  method,
  notes,
}) {
  return pick(
    {
      paymentNumber,
      name: partyName,
      amount: round2(amount),
      method,
      notes,
    },
    ['paymentNumber', 'name', 'amount', 'method', 'notes']
  );
}

/** Summarize cart/purchase lines for audit (cap size). */
export function linesAuditMeta(items, limit = 20) {
  if (!Array.isArray(items) || !items.length) return undefined;
  return items.slice(0, limit).map((item) =>
    pick(
      {
        productName: item.productName || item.name,
        sku: item.sku,
        quantity: num(item.quantity),
        sellingPrice: round2(item.sellingPrice ?? item.price),
        total: round2(item.total),
        batchNo: item.batchNo,
      },
      ['productName', 'sku', 'quantity', 'sellingPrice', 'total', 'batchNo']
    )
  );
}
