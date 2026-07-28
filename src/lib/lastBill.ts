import type { Invoice } from '@/types/pos';

const STORAGE_KEY = 'payilo_last_invoice';

export function saveLastInvoice(invoice: Invoice): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(invoice));
  } catch {
    /* quota / private mode */
  }
}

export function loadLastInvoice(): Invoice | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Invoice;
    if (!parsed?.invoiceNumber || !Array.isArray(parsed.items)) return null;
    return parsed;
  } catch {
    return null;
  }
}
