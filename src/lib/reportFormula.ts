/**
 * Safe Crystal-style report filter formulas.
 * Supports: qty > 0 | qty > 0 and category = "Syrup" | name contains "Panadol"
 * No eval — only allowlisted fields and ops.
 */

export type FormulaValue = string | number | boolean | null;
export type FormulaRowContext = Record<string, FormulaValue>;

export type FormulaParseOk = {
  ok: true;
  /** Normalized formula text (trimmed). */
  normalized: string;
  match: (ctx: FormulaRowContext) => boolean;
};

export type FormulaParseErr = {
  ok: false;
  error: string;
};

export type FormulaParseResult = FormulaParseOk | FormulaParseErr;

type Token =
  | { kind: 'num'; value: number }
  | { kind: 'str'; value: string }
  | { kind: 'bool'; value: boolean }
  | { kind: 'id'; value: string }
  | { kind: 'op'; value: string }
  | { kind: 'and' }
  | { kind: 'or' }
  | { kind: 'contains' }
  | { kind: 'lparen' }
  | { kind: 'rparen' };

/** Stock inventory fields available in formulas. */
export const STOCK_FORMULA_FIELDS = [
  'qty',
  'stock',
  'packs',
  'loose',
  'cost',
  'retail',
  'value',
  'category',
  'name',
  'sku',
  'barcode',
  'unit',
  'low',
  'out',
  'dead',
  'expired',
  'expiring',
  'missingexpiry',
] as const;

export type StockFormulaFieldId = (typeof STOCK_FORMULA_FIELDS)[number];
export type FormulaFieldKind = 'number' | 'text' | 'boolean';
export type FormulaFieldGroup = 'Quantity' | 'Pricing' | 'Product' | 'Status';

export type FormulaFieldDef = {
  id: StockFormulaFieldId;
  label: string;
  group: FormulaFieldGroup;
  type: FormulaFieldKind;
  /** One-line explanation shown in the Formula Workshop. */
  description: string;
  /** Short usage sample. */
  example: string;
};

/** Catalog for Formula Workshop (labels + help). Insert token is always `id`. */
export const STOCK_FORMULA_FIELD_DEFS: FormulaFieldDef[] = [
  {
    id: 'qty',
    label: 'Quantity',
    group: 'Quantity',
    type: 'number',
    description: 'Total available units (packs × pack size + loose).',
    example: 'qty > 0',
  },
  {
    id: 'stock',
    label: 'Stock (alias)',
    group: 'Quantity',
    type: 'number',
    description: 'Same value as qty. Kept for Crystal-style compatibility.',
    example: 'stock > 0',
  },
  {
    id: 'packs',
    label: 'Packs',
    group: 'Quantity',
    type: 'number',
    description: 'Whole-pack count only (excludes loose units).',
    example: 'packs >= 2',
  },
  {
    id: 'loose',
    label: 'Loose',
    group: 'Quantity',
    type: 'number',
    description: 'Loose units outside of full packs.',
    example: 'loose > 0',
  },
  {
    id: 'cost',
    label: 'Cost price',
    group: 'Pricing',
    type: 'number',
    description: 'Unit cost / purchase price.',
    example: 'cost > 100',
  },
  {
    id: 'retail',
    label: 'Retail price',
    group: 'Pricing',
    type: 'number',
    description: 'Unit selling (retail) price.',
    example: 'retail >= 50',
  },
  {
    id: 'value',
    label: 'Stock value',
    group: 'Pricing',
    type: 'number',
    description: 'Inventory value at cost for the row.',
    example: 'value > 1000',
  },
  {
    id: 'name',
    label: 'Item name',
    group: 'Product',
    type: 'text',
    description: 'Product display name. Use = for exact match, contains for partial.',
    example: 'name contains "Panadol"',
  },
  {
    id: 'sku',
    label: 'SKU',
    group: 'Product',
    type: 'text',
    description: 'Stock-keeping unit / product code.',
    example: 'sku = "P-100"',
  },
  {
    id: 'barcode',
    label: 'Barcode',
    group: 'Product',
    type: 'text',
    description: 'Product barcode / GTIN.',
    example: 'barcode contains "890"',
  },
  {
    id: 'category',
    label: 'Category',
    group: 'Product',
    type: 'text',
    description: 'Product category name.',
    example: 'category = "Syrup"',
  },
  {
    id: 'unit',
    label: 'Unit',
    group: 'Product',
    type: 'text',
    description: 'Unit of measure label (e.g. Tab, Bottle).',
    example: 'unit = "Tab"',
  },
  {
    id: 'low',
    label: 'Low stock',
    group: 'Status',
    type: 'boolean',
    description: 'True when quantity is at or below the reorder level.',
    example: 'low = true',
  },
  {
    id: 'out',
    label: 'Out of stock',
    group: 'Status',
    type: 'boolean',
    description: 'True when available quantity is zero.',
    example: 'out = true',
  },
  {
    id: 'dead',
    label: 'Dead stock',
    group: 'Status',
    type: 'boolean',
    description: 'True when the item is flagged as dead / non-moving.',
    example: 'dead = true',
  },
  {
    id: 'expired',
    label: 'Expired',
    group: 'Status',
    type: 'boolean',
    description: 'True when the batch or item expiry date has passed.',
    example: 'expired = true',
  },
  {
    id: 'expiring',
    label: 'Expiring soon',
    group: 'Status',
    type: 'boolean',
    description: 'True when expiry falls within the near-expiry window.',
    example: 'expiring = true',
  },
  {
    id: 'missingexpiry',
    label: 'Missing expiry',
    group: 'Status',
    type: 'boolean',
    description: 'True when an expiry date is required but not recorded.',
    example: 'missingexpiry = true',
  },
];

export const STOCK_FORMULA_FIELD_GROUPS: FormulaFieldGroup[] = [
  'Quantity',
  'Pricing',
  'Product',
  'Status',
];

export const STOCK_FORMULA_PRESETS = [
  { label: 'In stock', formula: 'qty > 0' },
  { label: 'Out of stock', formula: 'out = true' },
  { label: 'Low stock', formula: 'low = true' },
  { label: 'Expired', formula: 'expired = true' },
  { label: 'Expiring soon', formula: 'expiring = true' },
  { label: 'Dead stock', formula: 'dead = true' },
] as const;

const FIELD_SET = new Set<string>(STOCK_FORMULA_FIELDS);

const COMPARE_OPS = new Set(['>', '>=', '<', '<=', '=', '==', '!=', '<>']);

function normalizeField(raw: string): string {
  return raw.replace(/^\{|\}$/g, '').trim().toLowerCase();
}

function tokenize(input: string): { ok: true; tokens: Token[] } | { ok: false; error: string } {
  const tokens: Token[] = [];
  let i = 0;
  const s = input;

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ kind: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'rparen' });
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      let out = '';
      while (i < s.length && s[i] !== quote) {
        if (s[i] === '\\' && i + 1 < s.length) {
          out += s[i + 1];
          i += 2;
          continue;
        }
        out += s[i];
        i += 1;
      }
      if (i >= s.length) return { ok: false, error: 'Unclosed string' };
      i += 1;
      tokens.push({ kind: 'str', value: out });
      continue;
    }

    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < s.length && /[0-9.]/.test(s[j])) j += 1;
      const raw = s.slice(i, j);
      const n = Number(raw);
      if (!Number.isFinite(n)) return { ok: false, error: `Invalid number "${raw}"` };
      tokens.push({ kind: 'num', value: n });
      i = j;
      continue;
    }

    const two = s.slice(i, i + 2);
    if (COMPARE_OPS.has(two) || two === '<>') {
      tokens.push({ kind: 'op', value: two === '==' ? '=' : two });
      i += 2;
      continue;
    }
    if (COMPARE_OPS.has(ch)) {
      tokens.push({ kind: 'op', value: ch });
      i += 1;
      continue;
    }

    if (/[A-Za-z_{]/.test(ch)) {
      let j = i;
      if (s[j] === '{') {
        j += 1;
        while (j < s.length && s[j] !== '}') j += 1;
        if (j >= s.length) return { ok: false, error: 'Unclosed {field}' };
        j += 1;
      } else {
        while (j < s.length && /[A-Za-z0-9_]/.test(s[j])) j += 1;
      }
      const raw = s.slice(i, j);
      const lower = normalizeField(raw);
      if (lower === 'and') tokens.push({ kind: 'and' });
      else if (lower === 'or') tokens.push({ kind: 'or' });
      else if (lower === 'contains') tokens.push({ kind: 'contains' });
      else if (lower === 'true') tokens.push({ kind: 'bool', value: true });
      else if (lower === 'false') tokens.push({ kind: 'bool', value: false });
      else tokens.push({ kind: 'id', value: lower });
      i = j;
      continue;
    }

    return { ok: false, error: `Unexpected character "${ch}"` };
  }

  return { ok: true, tokens };
}

type AstNode =
  | { type: 'cmp'; field: string; op: string; value: FormulaValue }
  | { type: 'contains'; field: string; value: string }
  | { type: 'and'; left: AstNode; right: AstNode }
  | { type: 'or'; left: AstNode; right: AstNode };

class Parser {
  private i = 0;
  constructor(private tokens: Token[]) {}

  parse(): { ok: true; ast: AstNode } | { ok: false; error: string } {
    if (this.tokens.length === 0) return { ok: false, error: 'Empty formula' };
    try {
      const ast = this.parseOr();
      if (this.i < this.tokens.length) {
        return { ok: false, error: 'Unexpected extra tokens' };
      }
      return { ok: true, ast };
    } catch (e: unknown) {
      return { ok: false, error: e instanceof Error ? e.message : 'Invalid formula' };
    }
  }

  private peek(): Token | undefined {
    return this.tokens[this.i];
  }

  private take(): Token {
    const t = this.tokens[this.i];
    if (!t) throw new Error('Unexpected end of formula');
    this.i += 1;
    return t;
  }

  private parseOr(): AstNode {
    let left = this.parseAnd();
    while (this.peek()?.kind === 'or') {
      this.take();
      left = { type: 'or', left, right: this.parseAnd() };
    }
    return left;
  }

  private parseAnd(): AstNode {
    let left = this.parsePrimary();
    while (this.peek()?.kind === 'and') {
      this.take();
      left = { type: 'and', left, right: this.parsePrimary() };
    }
    return left;
  }

  private parsePrimary(): AstNode {
    if (this.peek()?.kind === 'lparen') {
      this.take();
      const inner = this.parseOr();
      if (this.peek()?.kind !== 'rparen') throw new Error('Missing ")"');
      this.take();
      return inner;
    }
    return this.parseComparison();
  }

  private parseComparison(): AstNode {
    const leftTok = this.take();
    if (leftTok.kind !== 'id') throw new Error('Expected a field name');
    const field = leftTok.value;
    if (!FIELD_SET.has(field)) {
      throw new Error(`Unknown field "${field}"`);
    }

    const next = this.peek();
    if (next?.kind === 'contains') {
      this.take();
      const valTok = this.take();
      if (valTok.kind !== 'str' && valTok.kind !== 'id' && valTok.kind !== 'num') {
        throw new Error('contains needs a text or number value');
      }
      const text =
        valTok.kind === 'str' ? valTok.value : valTok.kind === 'num' ? String(valTok.value) : valTok.value;
      return { type: 'contains', field, value: text };
    }

    if (!next || next.kind !== 'op') throw new Error('Expected comparison operator (>, =, …)');
    const opTok = this.take() as Extract<Token, { kind: 'op' }>;
    const op = opTok.value === '==' ? '=' : opTok.value;

    const right = this.take();
    let value: FormulaValue;
    if (right.kind === 'num') value = right.value;
    else if (right.kind === 'str') value = right.value;
    else if (right.kind === 'bool') value = right.value;
    else if (right.kind === 'id') {
      // bare true/false already handled; treat other ids as string literals for convenience
      if (right.value === 'true') value = true;
      else if (right.value === 'false') value = false;
      else value = right.value;
    } else {
      throw new Error('Expected a value after operator');
    }

    return { type: 'cmp', field, op, value };
  }
}

function asNumber(v: FormulaValue): number {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v == null || v === '') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

function asString(v: FormulaValue): string {
  if (v == null) return '';
  return String(v);
}

function evalAst(node: AstNode, ctx: FormulaRowContext): boolean {
  if (node.type === 'and') return evalAst(node.left, ctx) && evalAst(node.right, ctx);
  if (node.type === 'or') return evalAst(node.left, ctx) || evalAst(node.right, ctx);

  if (node.type === 'contains') {
    const left = asString(ctx[node.field]).toLowerCase();
    return left.includes(node.value.toLowerCase());
  }

  const leftRaw = ctx[node.field];
  const right = node.value;
  const op = node.op;

  if (typeof right === 'string' && (op === '=' || op === '!=' || op === '<>')) {
    const eq = asString(leftRaw).toLowerCase() === right.toLowerCase();
    return op === '=' ? eq : !eq;
  }

  if (typeof right === 'boolean' || typeof leftRaw === 'boolean') {
    const lv = Boolean(leftRaw);
    const rv = typeof right === 'boolean' ? right : asNumber(right) !== 0;
    if (op === '=' || op === '==') return lv === rv;
    if (op === '!=' || op === '<>') return lv !== rv;
  }

  const ln = asNumber(leftRaw);
  const rn = asNumber(right);
  if (!Number.isFinite(ln) || !Number.isFinite(rn)) return false;

  switch (op) {
    case '>':
      return ln > rn;
    case '>=':
      return ln >= rn;
    case '<':
      return ln < rn;
    case '<=':
      return ln <= rn;
    case '=':
    case '==':
      return Math.abs(ln - rn) < 1e-9;
    case '!=':
    case '<>':
      return Math.abs(ln - rn) >= 1e-9;
    default:
      return false;
  }
}

/** Parse a report filter formula. Empty / whitespace → match all. */
export function parseReportFormula(source: string): FormulaParseResult {
  const trimmed = String(source || '').trim();
  if (!trimmed) {
    return {
      ok: true,
      normalized: '',
      match: () => true,
    };
  }

  const tok = tokenize(trimmed);
  if (!tok.ok) return tok;

  const parsed = new Parser(tok.tokens).parse();
  if (!parsed.ok) return parsed;

  const ast = parsed.ast;
  return {
    ok: true,
    normalized: trimmed,
    match: (ctx) => evalAst(ast, ctx),
  };
}

/** Available pieces for formula `qty` — packs×size + loose when pack size > 1. */
export function stockAvailableQty(row: {
  stock?: number | null;
  looseQty?: number | null;
  unitsPerPack?: number | null;
}): number {
  const packs = Number(row.stock) || 0;
  const loose = Number(row.looseQty) || 0;
  const pack = Number(row.unitsPerPack) || 0;
  if (pack > 1) return packs * pack + loose;
  return packs + loose;
}

export function stockRowToFormulaContext(row: {
  name?: string;
  sku?: string;
  barcode?: string;
  category?: string;
  unit?: string;
  stock?: number | null;
  looseQty?: number | null;
  unitsPerPack?: number | null;
  costPrice?: number | null;
  sellingPrice?: number | null;
  stockValue?: number | null;
  retailValue?: number | null;
  low?: boolean;
  out?: boolean;
  dead?: boolean;
  expired?: boolean;
  expiring?: boolean;
  missingExpiry?: boolean;
}): FormulaRowContext {
  const packs = Number(row.stock) || 0;
  const loose = Number(row.looseQty) || 0;
  const qty = stockAvailableQty(row);
  return {
    qty,
    stock: qty,
    packs,
    loose,
    cost: Number(row.costPrice) || 0,
    retail: Number(row.sellingPrice) || 0,
    value: Number(row.stockValue) || 0,
    category: row.category || '',
    name: row.name || '',
    sku: row.sku || '',
    barcode: row.barcode || '',
    unit: row.unit || '',
    low: Boolean(row.low),
    out: Boolean(row.out),
    dead: Boolean(row.dead),
    expired: Boolean(row.expired),
    expiring: Boolean(row.expiring),
    missingexpiry: Boolean(row.missingExpiry),
  };
}

export const STOCK_FORMULA_EXAMPLES = STOCK_FORMULA_PRESETS.map((p) => p.formula);
export const STOCK_FORMULA_QUICK = STOCK_FORMULA_EXAMPLES;

export function getStockFormulaFieldDef(id: string): FormulaFieldDef | undefined {
  const key = id.replace(/^\{|\}$/g, '').trim().toLowerCase();
  return STOCK_FORMULA_FIELD_DEFS.find((f) => f.id === key);
}
