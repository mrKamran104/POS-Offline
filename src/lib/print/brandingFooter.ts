import { getEditionReceiptLine, resolveBuildEdition } from '@/lib/branding';
import { escapeHtml } from './utils';

/** Hidden node — per-page footer reads promo text from here at preview/print time. */
export function a4FooterPromoMetaHtml(edition?: unknown): string {
  const promo = getEditionReceiptLine(edition ?? resolveBuildEdition());
  return `<div class="a4-footer-meta" data-promo="${escapeHtml(promo)}" hidden aria-hidden="true"></div>`;
}

/** @deprecated Per-page footer replaces the end-of-document block. */
export function dualPrintFooterHtml(_leftText?: string, edition?: unknown): string {
  return a4FooterPromoMetaHtml(edition);
}
