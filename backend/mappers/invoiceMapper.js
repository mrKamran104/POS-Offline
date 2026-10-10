import { stripInvoice } from '../permissions.js';

/**
 * Map an invoices DB row to the API invoice shape.
 * @param {object} authRepository - used to resolve createdByName when not provided
 */
export function createInvoiceMapper(authRepository) {
  return async function mapInvoice(row, perms, extras = {}) {
    const createdBy = row.created_by || extras.createdBy || null;
    let createdByName = extras.createdByName;
    if (createdByName == null && createdBy) {
      try {
        const u = await authRepository.getUserById(createdBy);
        createdByName = u?.full_name || '';
      } catch {
        createdByName = '';
      }
    }
    return stripInvoice(
      {
        id: row.id,
        invoiceNumber: row.invoice_number,
        customerId: row.customer_id,
        customerName: row.customer_name,
        items: JSON.parse(row.items || '[]'),
        subtotal: row.subtotal,
        discount: row.discount,
        tax: row.tax ?? 0,
        total: row.total,
        profit: row.profit,
        paymentMethod: row.payment_method || 'cash',
        cashAmount: row.cash_amount ?? 0,
        cardAmount: row.card_amount ?? 0,
        creditAmount: row.credit_amount ?? 0,
        bankAmount: row.bank_amount ?? 0,
        chequeAmount: row.cheque_amount ?? 0,
        jazzcashAmount: row.jazzcash_amount ?? 0,
        easypaisaAmount: row.easypaisa_amount ?? 0,
        salesman: row.salesman || undefined,
        createdBy: createdBy || undefined,
        createdByName: createdByName || undefined,
        createdAt: row.created_at,
        notes: row.notes,
        fbrInvoiceNumber: row.fbr_invoice_number || undefined,
        fbrStatus: row.fbr_status || undefined,
        fbrSubmittedAt: row.fbr_submitted_at || undefined,
        fbrLastError: row.fbr_last_error || undefined,
        ...(extras.returnCount != null ? { returnCount: Number(extras.returnCount) || 0 } : {}),
      },
      perms
    );
  };
}
