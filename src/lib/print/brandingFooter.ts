import { getEditionReceiptLine, resolveBuildEdition } from '@/lib/branding';
import { escapeHtml } from './utils';

/** Default left-side disclaimer on A4 reports. */
export const DEFAULT_COMPUTER_GENERATED = 'This is a computer-generated report.';

/**
 * A4 report footer: left = computer-generated (or custom), right = edition promo.
 */
export function dualPrintFooterHtml(
  leftText = DEFAULT_COMPUTER_GENERATED,
  edition?: unknown
): string {
  const left = String(leftText || '').trim() || DEFAULT_COMPUTER_GENERATED;
  const receiptLine = getEditionReceiptLine(edition ?? resolveBuildEdition());
  return `<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-top:28px;padding-top:12px;border-top:1px solid #ddd;font-size:10px;color:#666;line-height:1.4">
    <span style="flex:1;min-width:0;text-align:left">${escapeHtml(left)}</span>
    <span style="flex:1;min-width:0;text-align:right">${escapeHtml(receiptLine)}</span>
  </div>`;
}
