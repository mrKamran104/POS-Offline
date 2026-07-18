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

export function sumItemsQty(items: { quantity: number }[]): number {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}

export function padLine(left: string, right: string, width = 32): string {
  const maxLeft = width - right.length - 1;
  const trimmed = left.length > maxLeft ? `${left.slice(0, maxLeft - 1)}…` : left;
  return `${trimmed}${' '.repeat(Math.max(1, width - trimmed.length - right.length))}${right}`;
}

export function openPrintDocument(html: string, title: string) {
  const printWindow = window.open('', '_blank');
  if (!printWindow) return;
  printWindow.document.write(html);
  printWindow.document.close();
  setTimeout(() => printWindow.print(), 300);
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
