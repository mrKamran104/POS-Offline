import { ensurePrintFileTitle, titleFromPrintHtml } from './printFileTitle';
import { detectPrintOrientation, injectA4PrintFoot } from './pageFeet';
import { a4PageSizePx } from './styles';

export function escapeHtml(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function multilineHtml(text: string | null | undefined): string {
  return escapeHtml(text).replace(/\n/g, '<br>');
}

export function formatMoney(amount: number, symbol: string): string {
  const formatted = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const prefix = amount < 0 ? '-' : '';
  return `${prefix}${symbol} ${formatted}`;
}

/** Amount only — no currency symbol (thermal receipts). */
export function formatPlainAmount(amount: number): string {
  const formatted = Math.abs(amount).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  const prefix = amount < 0 ? '-' : '';
  return `${prefix}${formatted}`;
}

export function sumItemsQty(items: { quantity: number }[]): number {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}

export function padLine(left: string, right: string, width = 32): string {
  const maxLeft = width - right.length - 1;
  const trimmed = left.length > maxLeft ? `${left.slice(0, maxLeft - 1)}…` : left;
  return `${trimmed}${' '.repeat(Math.max(1, width - trimmed.length - right.length))}${right}`;
}

/**
 * Opens the system print dialog without a popup window (hidden iframe).
 * Sets the main window document.title so Electron/Chrome "Save as PDF"
 * picks the Pascal file name instead of the app title.
 */
export function openPrintDocument(html: string, title: string): boolean {
  const fileTitle = ensurePrintFileTitle(titleFromPrintHtml(html, title) || title);
  const orientation = detectPrintOrientation(html);
  const { widthPx, heightPx } = a4PageSizePx(orientation);
  const iframe = document.createElement('iframe');
  iframe.setAttribute('title', fileTitle);
  iframe.setAttribute('aria-hidden', 'true');
  Object.assign(iframe.style, {
    position: 'fixed',
    right: '0',
    bottom: '0',
    width: `${widthPx}px`,
    height: `${Math.max(heightPx * 8, 12000)}px`,
    border: '0',
    opacity: '0',
    pointerEvents: 'none',
  });
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  const doc = win?.document;
  if (!win || !doc) {
    iframe.remove();
    return false;
  }

  doc.open();
  doc.write(html);
  doc.close();
  try {
    doc.title = fileTitle;
  } catch {
    /* ignore */
  }

  const previousTitle = document.title;
  document.title = fileTitle;

  const restoreTitle = () => {
    try {
      document.title = previousTitle;
    } catch {
      /* ignore */
    }
  };

  const isA4TableReport =
    html.includes('data-promo') ||
    html.includes('a4-footer-meta') ||
    html.includes('rpt-doc') ||
    html.includes('a4-preview-sheet');
  const refreshPageFeet = () => {
    if (!isA4TableReport) return;
    injectA4PrintFoot(doc, orientation, { iframe });
  };

  let cleaned = false;
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    win.removeEventListener('beforeprint', refreshPageFeet);
    restoreTitle();
    setTimeout(() => {
      try {
        iframe.remove();
      } catch {
        /* ignore */
      }
    }, 1000);
  };

  const doPrint = () => {
    const onAfterPrint = () => {
      win.removeEventListener('afterprint', onAfterPrint);
      cleanup();
    };
    try {
      win.addEventListener('beforeprint', refreshPageFeet);
      refreshPageFeet();
      win.addEventListener('afterprint', onAfterPrint);
      win.focus();
      win.print();
      // Safety if afterprint never fires (some Electron builds).
      setTimeout(cleanup, 5 * 60_000);
    } catch {
      cleanup();
    }
  };

  // Give images/fonts a moment to settle before printing.
  setTimeout(doPrint, 300);
  return true;
}

export function wrapPrintDocument(title: string, body: string, css: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>${css}</style>
</head>
<body>${body}</body>
</html>`;
}
