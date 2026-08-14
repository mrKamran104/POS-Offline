import { getReceiptPromoLine, resolveBuildEdition } from '@/lib/branding';
import { escapeHtml } from './utils';

/** Hidden node — per-page footer reads promo text from here at preview/print time. */
export function a4FooterPromoMetaHtml(
  edition?: unknown,
  kind: 'thermal' | 'a4' | 'report' = 'report'
): string {
  const promo = getReceiptPromoLine(edition ?? resolveBuildEdition(), kind);
  return `<div class="a4-footer-meta" data-promo="${escapeHtml(promo)}" hidden aria-hidden="true"></div>`;
}
