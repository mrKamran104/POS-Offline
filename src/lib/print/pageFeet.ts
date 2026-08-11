import {
  A4_PAGE_FOOT_CLASS,
  a4PageSizePx,
  type PrintPageOrientation,
} from './styles';

const FOOTER_BAR_PX = 26;

export function estimatePagesFromNaturalHeight(
  naturalHeightPx: number,
  pageHeightPx: number
): number {
  if (naturalHeightPx <= 0 || pageHeightPx <= 0) return 1;
  const slack = 16;
  return Math.max(1, Math.ceil((naturalHeightPx - slack) / pageHeightPx));
}

export function printablePageHeightPx(orientation: PrintPageOrientation = 'portrait'): number {
  const marginPx = Math.round((12 / 25.4) * 96);
  const { heightPx } = a4PageSizePx(orientation);
  return Math.max(1, heightPx - marginPx * 2);
}

export function detectPrintOrientation(html: string): PrintPageOrientation {
  return /size:\s*A4\s+landscape/i.test(html) ? 'landscape' : 'portrait';
}

function readFooterPromo(doc: Document): string {
  return doc.querySelector('.a4-footer-meta')?.getAttribute('data-promo')?.trim() || '';
}

function measureNaturalHeight(doc: Document): number {
  const body = doc.body;
  if (!body) return 0;
  const prevMin = body.style.minHeight;
  body.style.minHeight = '0px';
  const h = Math.ceil(Math.max(body.scrollHeight, body.offsetHeight));
  body.style.minHeight = prevMin;
  return h;
}

function clearPageFeet(doc: Document) {
  doc.querySelectorAll(`.${A4_PAGE_FOOT_CLASS}`).forEach((el) => el.remove());
}

function makeFoot(doc: Document, promo: string, pageLabel: string): HTMLDivElement {
  const foot = doc.createElement('div');
  foot.className = A4_PAGE_FOOT_CLASS;
  foot.setAttribute('aria-hidden', 'true');

  const left = doc.createElement('span');
  left.className = 'a4-page-foot-promo';
  left.textContent = promo;

  const right = doc.createElement('span');
  right.className = 'a4-page-foot-page';
  right.textContent = pageLabel;

  foot.appendChild(left);
  foot.appendChild(right);
  return foot;
}

/** Screen preview — one absolute footer per virtual page. */
export function injectA4PreviewFeet(
  doc: Document | null | undefined,
  orientation: PrintPageOrientation = 'portrait'
): number {
  if (!doc?.body) return 1;

  const printableStep = printablePageHeightPx(orientation);
  doc.body.style.position = 'relative';
  clearPageFeet(doc);

  const natural = measureNaturalHeight(doc);
  if (printableStep <= 0) return 1;

  const totalPages = estimatePagesFromNaturalHeight(natural, printableStep);
  const promo = readFooterPromo(doc);

  for (let i = 0; i < totalPages; i++) {
    const foot = makeFoot(doc, promo, `Page ${i + 1} of ${totalPages}`);
    foot.style.position = 'absolute';
    foot.style.left = '0';
    foot.style.right = '0';
    if (totalPages === 1) {
      foot.style.bottom = '2mm';
      foot.style.top = 'auto';
    } else {
      foot.style.top = `${(i + 1) * printableStep - FOOTER_BAR_PX}px`;
      foot.style.bottom = 'auto';
    }
    doc.body.appendChild(foot);
  }

  return totalPages;
}

/**
 * Print/PDF — measure page count, inject one footer per printed page.
 * Page number is plain text (no CSS counter) so it works in Electron/Chrome PDF.
 */
export function injectA4PrintFoot(
  doc: Document | null | undefined,
  orientation: PrintPageOrientation = 'portrait'
): void {
  if (!doc?.body) return;

  const printableStep = printablePageHeightPx(orientation);
  clearPageFeet(doc);
  doc.body.style.position = 'static';

  const natural = measureNaturalHeight(doc);
  const totalPages = printableStep > 0
    ? estimatePagesFromNaturalHeight(natural, printableStep)
    : 1;
  const promo = readFooterPromo(doc);

  // One fixed-position footer — shown on every printed page.
  // Text shows "Page 1 of N"; for multi-page browsers cannot inject per-page
  // numbers without CSS counters, so we show total only.
  const pageLabel = totalPages > 1 ? `Page 1–${totalPages} of ${totalPages}` : `Page 1 of 1`;
  const foot = makeFoot(doc, promo, pageLabel);
  foot.style.position = 'fixed';
  foot.style.bottom = '0';
  foot.style.left = '0';
  foot.style.right = '0';
  doc.body.appendChild(foot);
}

/** @deprecated */
export function injectA4PageFeet(
  doc: Document | null | undefined,
  orientation: PrintPageOrientation = 'portrait'
): number {
  return injectA4PreviewFeet(doc, orientation);
}
