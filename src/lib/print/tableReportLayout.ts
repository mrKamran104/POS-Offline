export type ReportColumnKind = 'text' | 'number' | 'date' | 'serial';

export type LayoutColumn = {
  key: string;
  label: string;
  align: 'left' | 'right' | 'center';
  kind: ReportColumnKind;
  hug: boolean;
  emphasis: string;
  nowrap: boolean;
};

const SERIAL_KEYS = new Set(['sn']);
const CROWDED_COLUMN_THRESHOLD = 10;

const DATE_KEYS = new Set([
  'date',
  'dateTime',
  'expenseDate',
  'day',
  'expiry',
  'expiryDate',
  'createdAt',
  'at',
  'lastSale',
  'lastSaleDate',
]);

const HUG_KEYS = new Set([
  'sn',
  'invoiceNumber',
  'purchaseNumber',
  'returnNumber',
  'expenseNumber',
  'quotationNumber',
  'poNumber',
  'paymentNumber',
  'adjustmentNumber',
  'paymentMethod',
  'payment',
  'method',
  'itemCount',
  'lines',
  'lineCount',
  'salesman',
  'customerName',
  'customer',
  'userName',
  'user',
  'dateTime',
  'action',
  'entity',
  'discPct',
]);

const LONG_TEXT_KEYS = new Set([
  'name',
  'productName',
  'item',
  'summary',
  'description',
  'notes',
  'note',
  'line',
  'particulars',
  'supplierName',
  'supplier',
]);

const CODE_KEYS = new Set([
  'sku',
  'barcode',
  'batch',
  'batchNo',
  'unit',
  'location',
  'invoiceNumber',
  'purchaseNumber',
  'returnNumber',
  'expenseNumber',
  'quotationNumber',
  'poNumber',
  'paymentNumber',
  'adjustmentNumber',
]);

const TEXT_KEYS = new Set([
  ...CODE_KEYS,
  ...LONG_TEXT_KEYS,
  ...DATE_KEYS,
  'reason',
  'ref',
  'entity',
  'action',
  'type',
  'method',
  'paymentMethod',
  'phone',
  'bucket',
  'userName',
]);

function inferKind(col: { key: string; label?: string; align?: string; kind?: string }): ReportColumnKind {
  if (col.kind === 'text' || col.kind === 'number' || col.kind === 'date' || col.kind === 'serial') {
    return col.kind;
  }
  if (SERIAL_KEYS.has(col.key)) return 'serial';
  if (DATE_KEYS.has(col.key) || /date/i.test(col.key) || /date/i.test(col.label || '')) {
    return 'date';
  }
  const align = col.align === 'right' || col.align === 'center' ? col.align : 'left';
  if (align !== 'left') return 'number';
  if (TEXT_KEYS.has(col.key) || col.key === 'status') return 'text';
  return 'text';
}

function isSerialCol(col: { key: string; kind: ReportColumnKind }) {
  return col.kind === 'serial' || col.key === 'sn';
}

function resolveHug(
  c: { key: string; hug?: boolean },
  kind: ReportColumnKind
) {
  if (kind === 'serial' || c.key === 'sn') return true;
  if (c.hug === false) return false;
  return c.hug === true || HUG_KEYS.has(c.key);
}

function isHugCol(col: LayoutColumn) {
  return isSerialCol(col) || col.hug === true;
}

/** When every visible col hugs (e.g. Supplier hidden on Supplier Detail), leftover must not stretch S.#. */
function pickFallbackFillIndex(base: LayoutColumn[]) {
  const long = base.findIndex((c) => !isSerialCol(c) && LONG_TEXT_KEYS.has(c.key));
  if (long >= 0) return long;
  const preferred = ['notes', 'note', 'createdByName', 'user'];
  for (const key of preferred) {
    const i = base.findIndex((c) => c.key === key && !isSerialCol(c));
    if (i >= 0) return i;
  }
  for (let i = base.length - 1; i >= 0; i--) {
    if (!isSerialCol(base[i])) return i;
  }
  return -1;
}

function hugFlags(base: LayoutColumn[]) {
  const hug = base.map((c) => isHugCol(c));
  if (!hug.some((h) => !h)) {
    const fill = pickFallbackFillIndex(base);
    if (fill >= 0) hug[fill] = false;
  }
  return hug;
}

function buildColgroup(base: LayoutColumn[]) {
  if (!base.length) return '';
  const hug = hugFlags(base);
  const growN = hug.filter((h) => !h).length;
  const pct = growN > 0 ? (100 / growN).toFixed(4) : null;
  const cols = base
    .map((_, i) => {
      if (hug[i]) return '<col class="col-shrink" />';
      return `<col class="col-equal" style="width:${pct}%" />`;
    })
    .join('');
  return `<colgroup>${cols}</colgroup>`;
}

export function layoutTable(
  columns: Array<{
    key: string;
    label: string;
    align?: string;
    kind?: string;
    hug?: boolean;
    emphasis?: string;
  }>,
  _rows?: Record<string, string>[],
  _totalsRow?: Record<string, string> | null
) {
  if (!columns.length) {
    return {
      columns: [] as LayoutColumn[],
      colgroup: '',
      dense: false,
      crowded: false,
      headerWrap: false,
      hug: false,
    };
  }

  const base: LayoutColumn[] = columns.map((c) => {
    const kind = inferKind(c);
    const hug = resolveHug(c, kind);
    return {
      key: String(c.key || ''),
      label: String(c.label || ''),
      align: c.align === 'right' || c.align === 'center' ? c.align : 'left',
      kind,
      hug,
      emphasis: c.emphasis === 'danger' ? 'danger' : '',
      nowrap: hug || kind === 'number' || kind === 'date' || CODE_KEYS.has(c.key) || c.key === 'status',
    };
  });

  return {
    columns: base,
    colgroup: buildColgroup(base),
    dense: true,
    crowded: base.length >= CROWDED_COLUMN_THRESHOLD,
    headerWrap: false,
    hug: false,
  };
}
