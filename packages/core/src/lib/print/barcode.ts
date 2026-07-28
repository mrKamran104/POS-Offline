import JsBarcode from 'jsbarcode';

/**
 * Renders a scannable Code128 barcode to inline SVG markup. JsBarcode needs a
 * live SVG element to draw into, so we build one off-screen in the current
 * document and grab its serialized markup — the print target is a separate
 * iframe filled via `doc.write`, which can't run script to generate it itself.
 */
export function renderBarcodeSvgMarkup(
  value: string,
  opts: { height?: number; width?: number; fontSize?: number } = {}
): string {
  const code = String(value || '').trim();
  if (!code) return '';
  try {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    JsBarcode(svg, code, {
      // Code128 accepts any printable ASCII (SKU or scanner barcode), unlike
      // EAN/UPC which need a fixed digit count + valid checksum and would
      // throw for most catalog values.
      format: 'CODE128',
      displayValue: true,
      height: opts.height ?? 32,
      width: opts.width ?? 1.4,
      fontSize: opts.fontSize ?? 10,
      margin: 4,
    });
    return svg.outerHTML;
  } catch {
    return '';
  }
}
