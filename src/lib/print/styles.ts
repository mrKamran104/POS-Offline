/** Minimal shared A4 print / preview styles */

export type PrintPageOrientation = 'portrait' | 'landscape';

export const A4_PAGE_MARGIN = '12mm';
/** Horizontal inset — matches report content left/right (header, tables, footer). */
export const A4_SIDE_INSET = '14mm';

/** CSS px at 96dpi ≈ A4 short side (210mm) */
export const A4_SHORT_PX = 794;
/** CSS px at 96dpi ≈ A4 long side (297mm) */
export const A4_LONG_PX = Math.round((297 / 25.4) * 96);

export function a4PageSizePx(orientation: PrintPageOrientation = 'portrait') {
  if (orientation === 'landscape') {
    return { widthPx: A4_LONG_PX, heightPx: A4_SHORT_PX };
  }
  return { widthPx: A4_SHORT_PX, heightPx: A4_LONG_PX };
}

/** Shared bottom-right page label (preview + print). */
export const A4_PAGE_FOOT_CLASS = 'a4-page-foot';

export function a4PageFootCss(): string {
  return `
  body { position: relative; }
  .a4-footer-meta { display: none !important; }
  .${A4_PAGE_FOOT_CLASS} {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 16px;
    padding: 5px 0 2mm 0;
    border-top: 1px solid #ddd;
    font-size: 9px;
    color: #666;
    line-height: 1.35;
    pointer-events: none;
    box-sizing: border-box;
  }
  @media screen {
    .a4-page-foot--print { display: none !important; }
  }
  .a4-page-foot-promo {
    flex: 1;
    min-width: 0;
    text-align: left;
  }
  .a4-page-foot-page {
    flex-shrink: 0;
    text-align: right;
    color: #888;
    font-variant-numeric: tabular-nums;
  }
`;
}

export function buildA4BaseCss(orientation: PrintPageOrientation = 'portrait'): string {
  const landscape = orientation === 'landscape';
  const widthMm = landscape ? '297mm' : '210mm';
  const minHeightMm = landscape ? '210mm' : '297mm';
  const pageSize = landscape ? 'A4 landscape' : 'A4';

  return `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html { background: #fff; }
  body {
    font-family: Arial, 'Segoe UI', sans-serif;
    font-size: 13px;
    line-height: 1.45;
    color: #111;
    width: ${widthMm};
    max-width: ${widthMm};
    min-height: ${minHeightMm};
    margin: 0 auto;
    background: #fff;
  }
  .page {
    width: 100%;
    box-sizing: border-box;
  }
  @media screen {
    body {
      padding: ${A4_PAGE_MARGIN};
    }
    .a4-page-foot--print { display: none !important; }
  }
  @media print {
    body {
      width: auto;
      max-width: none;
      min-height: auto;
      padding: 0 !important;
      margin: 0;
    }
    .page { min-height: auto; }
    @page { size: ${pageSize}; margin: ${A4_PAGE_MARGIN}; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; }
    .${A4_PAGE_FOOT_CLASS} {
      position: fixed;
      bottom: 0;
      left: 0;
      right: 0;
      top: auto !important;
    }
  }
  ${a4PageFootCss()}
`;
}

/** Default portrait CSS (legacy import sites). */
export const A4_BASE_CSS = buildA4BaseCss('portrait');
