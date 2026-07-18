/** Minimal shared A4 print styles */
export const A4_PAGE_MARGIN = '12mm';

export const A4_BASE_CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html { background: #fff; }
  body {
    font-family: Arial, 'Segoe UI', sans-serif;
    font-size: 13px;
    line-height: 1.45;
    color: #111;
    width: 210mm;
    max-width: 210mm;
    min-height: 297mm;
    margin: 0 auto;
    background: #fff;
  }
  .page {
    width: 100%;
    min-height: 297mm;
    box-sizing: border-box;
  }
  @media screen {
    .page {
      padding: ${A4_PAGE_MARGIN} 14mm;
    }
  }
  @media print {
    body { width: auto; max-width: none; min-height: auto; }
    .page { padding: 0; min-height: auto; }
    @page { size: A4; margin: ${A4_PAGE_MARGIN}; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; }
  }
`;
