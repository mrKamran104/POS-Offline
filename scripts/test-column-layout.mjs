#!/usr/bin/env node
import { layoutTable } from '../backend/reports/columnLayout.js';

const sampleRows = [
  {
    sn: 1,
    name: 'Panadol Extra 500mg Tablets',
    sku: 'PAN-500-EXT',
    category: 'Pain Relief',
    stock: '120P+5L',
    unit: 'strip',
    location: 'Shelf A3',
    batchNo: 'BT2024-881',
    expiry: '12-08-26',
    costPrice: '1,250.00',
    stockValue: '150,000.00',
    sellingPrice: '1,800.00',
    retailValue: '216,000.00',
    barcode: '8901234567890',
    status: 'OK',
  },
];

const ALL_COLS = [
  { key: 'sn', label: 'S.#' },
  { key: 'name', label: 'Item' },
  { key: 'sku', label: 'SKU' },
  { key: 'category', label: 'Category' },
  { key: 'stock', label: 'Qty', align: 'right' },
  { key: 'unit', label: 'Unit' },
  { key: 'location', label: 'Loc' },
  { key: 'batchNo', label: 'Batch' },
  { key: 'expiry', label: 'Expiry' },
  { key: 'costPrice', label: 'Cost', align: 'right' },
  { key: 'stockValue', label: 'Stock val', align: 'right' },
  { key: 'sellingPrice', label: 'Retail', align: 'right' },
  { key: 'retailValue', label: 'Retail val', align: 'right' },
  { key: 'barcode', label: 'Barcode' },
  { key: 'status', label: 'Status', align: 'right' },
];

function colClassAt(colgroup, columns, key) {
  const i = columns.findIndex((c) => c.key === key);
  const tags = [...String(colgroup).matchAll(/<col\b([^>]*)>/g)].map((m) => m[1]);
  return tags[i] || '';
}

function showLayout(label, columns, rows) {
  const { columns: enriched, colgroup, dense, crowded } = layoutTable(columns, rows);
  console.log(`\n=== ${label} (${columns.length} cols)${dense ? ' [DENSE]' : ''}${crowded ? ' [CROWDED]' : ''} ===`);
  console.log(
    enriched.map((c) => `${c.key}:${c.kind}${c.nowrap ? ' nowrap' : ''}`).join(' | ')
  );
  console.log(colgroup);
  return { columns: enriched, colgroup, crowded };
}

{
  const columns = ALL_COLS.filter((c) => ['sn', 'name', 'sku', 'stock', 'retailValue', 'status'].includes(c.key));
  const { columns: enriched, colgroup } = showLayout('DEFAULT', columns, sampleRows);
  if (!colClassAt(colgroup, enriched, 'sn').includes('col-shrink')) {
    console.error('FAIL: S.# must hug content');
    process.exitCode = 1;
  }
  if (!colClassAt(colgroup, enriched, 'name').includes('col-equal')) {
    console.error('FAIL: Item shares leftover equally');
    process.exitCode = 1;
  }
  if (!colClassAt(colgroup, enriched, 'retailValue').includes('col-equal')) {
    console.error('FAIL: amounts share leftover equally (no fixed amount width)');
    process.exitCode = 1;
  }
  if (enriched.some((c) => c.fill || c.amount)) {
    console.error('FAIL: no fill/amount flags');
    process.exitCode = 1;
  }
  const rightKeys = new Set(['stock', 'retailValue', 'status']);
  for (const c of enriched) {
    const expected = rightKeys.has(c.key) ? 'right' : 'left';
    if (c.align !== expected) {
      console.error(`FAIL: ${c.key} align should be ${expected}, got ${c.align}`);
      process.exitCode = 1;
    }
  }
}

{
  const { colgroup, columns: enriched, crowded } = showLayout('ALL COLUMNS', ALL_COLS, sampleRows);
  if (!crowded) {
    console.error('FAIL: 15-col must be crowded');
    process.exitCode = 1;
  }
  if (!colClassAt(colgroup, enriched, 'sn').includes('col-shrink')) {
    console.error('FAIL: S.# hug');
    process.exitCode = 1;
  }
}

{
  const columns = [
    { key: 'sn', label: 'S.#' },
    { key: 'invoiceNumber', label: 'Invoice #' },
    { key: 'customerName', label: 'Customer' },
    { key: 'notes', label: 'Notes' },
    { key: 'discount', label: 'Discount', align: 'right' },
    { key: 'total', label: 'Total', align: 'right' },
  ];
  const rows = [{ sn: '1', invoiceNumber: 'INV-1001', customerName: 'Walk-in', notes: 'Retail', discount: '0.00', total: '264.50' }];
  const { columns: enriched, colgroup } = showLayout('SALES BILLS', columns, rows);
  if (!colClassAt(colgroup, enriched, 'sn').includes('col-shrink')) {
    console.error('FAIL: S.# hug');
    process.exitCode = 1;
  }
  if (!colClassAt(colgroup, enriched, 'invoiceNumber').includes('col-shrink')) {
    console.error('FAIL: Invoice # must hug content');
    process.exitCode = 1;
  }
  if (!colClassAt(colgroup, enriched, 'customerName').includes('col-shrink')) {
    console.error('FAIL: Customer must hug content');
    process.exitCode = 1;
  }
  if (!colClassAt(colgroup, enriched, 'discount').includes('col-equal')) {
    console.error('FAIL: Discount shares leftover');
    process.exitCode = 1;
  }
  if (!colClassAt(colgroup, enriched, 'total').includes('col-equal')) {
    console.error('FAIL: Total shares leftover');
    process.exitCode = 1;
  }
  const equalPcts = [...String(colgroup).matchAll(/width:([\d.]+)%/g)].map((m) => m[1]);
  if (equalPcts.length !== 3 || equalPcts.some((p) => p !== '33.3333')) {
    console.error('FAIL: 3 equal cols should be 33.3333% each', equalPcts);
    process.exitCode = 1;
  }
  if (enriched.find((c) => c.key === 'total')?.align !== 'right') {
    console.error('FAIL: Total must keep align=right');
    process.exitCode = 1;
  }
  if (enriched.find((c) => c.key === 'discount')?.align !== 'right') {
    console.error('FAIL: Discount must keep align=right');
    process.exitCode = 1;
  }
}

{
  const columns = [
    { key: 'purchaseNumber', label: 'Bill #' },
    { key: 'supplierName', label: 'Supplier' },
    { key: 'total', label: 'Total', align: 'right' },
  ];
  const { colgroup, columns: enriched } = showLayout('PURCHASE', columns, [
    { purchaseNumber: 'PUR-001', supplierName: 'ABC', total: '100.00' },
  ]);
  if (!colClassAt(colgroup, enriched, 'purchaseNumber').includes('col-shrink')) {
    console.error('FAIL: Bill # must hug');
    process.exitCode = 1;
  }
  if (!colClassAt(colgroup, enriched, 'total').includes('col-equal')) {
    console.error('FAIL: Total shares leftover');
    process.exitCode = 1;
  }
}

{
  const columns = [
    { key: 'sn', label: 'S.#' },
    { key: 'returnNumber', label: 'Return #' },
    { key: 'invoiceNumber', label: 'Invoice #' },
    { key: 'paymentMethod', label: 'Payment' },
    { key: 'itemCount', label: 'Lines', align: 'right' },
    { key: 'customerName', label: 'Customer' },
    { key: 'total', label: 'Total', align: 'right' },
  ];
  const { columns: enriched, colgroup } = showLayout('RETURNS', columns, [
    {
      sn: '1',
      returnNumber: 'RET-001',
      invoiceNumber: 'INV-001',
      paymentMethod: 'Cash',
      itemCount: '2',
      customerName: 'Walk-in',
      total: '50.00',
    },
  ]);
  for (const key of ['sn', 'returnNumber', 'invoiceNumber', 'paymentMethod', 'itemCount', 'customerName']) {
    if (!colClassAt(colgroup, enriched, key).includes('col-shrink')) {
      console.error(`FAIL: ${key} must hug content`);
      process.exitCode = 1;
    }
  }
  if (!colClassAt(colgroup, enriched, 'total').includes('col-equal')) {
    console.error('FAIL: Total shares leftover');
    process.exitCode = 1;
  }
}

{
  const columns = [
    { key: 'sn', label: 'S.#' },
    { key: 'purchaseNumber', label: 'Bill #', hug: true },
    { key: 'payMethod', label: 'Payment', hug: true },
    { key: 'itemCount', label: 'Lines', align: 'right', hug: true },
    { key: 'total', label: 'Total', align: 'right', hug: true },
  ];
  const { columns: enriched, colgroup } = showLayout('SUPPLIER DETAIL (no fill col)', columns, [
    { sn: '1', purchaseNumber: 'PUR-001', payMethod: 'Cash', itemCount: '2', total: '100.00' },
  ]);
  if (!colClassAt(colgroup, enriched, 'sn').includes('col-shrink')) {
    console.error('FAIL: S.# must stay content-width when all other cols hug');
    process.exitCode = 1;
  }
  if (!colClassAt(colgroup, enriched, 'purchaseNumber').includes('col-shrink')) {
    console.error('FAIL: Bill # must stay content-width; leftover should not land on codes');
    process.exitCode = 1;
  }
  if (!colClassAt(colgroup, enriched, 'total').includes('col-equal')) {
    console.error('FAIL: leftover should go to last non-S.# column (Total)');
    process.exitCode = 1;
  }
}

{
  const columns = [
    { key: 'sn', label: 'S.#' },
    { key: 'name', label: 'Item' },
    { key: 'stock', label: 'Qty', align: 'right' },
    { key: 'stockRequired', label: 'Required', align: 'right', hug: true, emphasis: 'danger' },
  ];
  const { columns: enriched } = showLayout('SHORT STOCK EMPHASIS', columns, [
    { sn: '1', name: 'Panadol', stock: '4', stockRequired: '16' },
  ]);
  const required = enriched.find((c) => c.key === 'stockRequired');
  if (required?.emphasis !== 'danger') {
    console.error('FAIL: Required column must keep danger emphasis');
    process.exitCode = 1;
  }
  if (required?.align !== 'right') {
    console.error('FAIL: Required column must stay right-aligned');
    process.exitCode = 1;
  }
}
