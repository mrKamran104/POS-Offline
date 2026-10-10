/**
 * Unified payment / receipt voucher register (supplier + customer collections).
 */
import { isSupplierRefundAlloc } from '../services/supplierPayables.js';

export function registerVoucherRoutes(app, {
  attachUser,
  requirePage: _requirePage,
  suppliersRepository,
  customersRepository,
}) {
  function canReadVouchers(perms) {
    const pages = perms?.pages || [];
    return pages.includes('payables') || pages.includes('credit');
  }

  app.get('/api/vouchers', attachUser, async (req, res) => {
    try {
      if (!canReadVouchers(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const q = String(req.query.q || '').trim().toLowerCase();
      const type = String(req.query.type || '').trim().toLowerCase();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 50;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;

      const rows = [];
      if (suppliersRepository) {
        const supplierRows = await suppliersRepository.listRecentPayments(500);
        for (const row of supplierRows) {
          const refund = isSupplierRefundAlloc(row.allocations);
          const voucherType = refund ? 'receipt' : 'payment';
          if (type === 'receipt' && voucherType !== 'receipt') continue;
          if (type === 'payment' && voucherType !== 'payment') continue;
          rows.push({
            id: row.id,
            voucherType,
            voucherNumber: row.payment_number,
            partyName: row.supplier_name,
            partyId: row.supplier_id,
            amount: Number(row.amount) || 0,
            method: row.method || 'cash',
            notes: row.notes || undefined,
            createdAt: row.created_at,
          });
        }
      }
      if (type !== 'payment' && customersRepository) {
        const creditRows = await customersRepository.listRecentCreditPayments(500);
        for (const row of creditRows) {
          rows.push({
            id: row.id,
            voucherType: 'receipt',
            voucherNumber: row.payment_number,
            partyName: row.customer_name,
            partyId: row.customer_id,
            amount: Number(row.amount) || 0,
            method: row.method || 'cash',
            notes: row.notes || undefined,
            createdAt: row.created_at,
          });
        }
      }

      rows.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
      let filtered = rows;
      if (q) {
        filtered = rows.filter((r) => {
          const hay = `${r.voucherNumber} ${r.partyName} ${r.method} ${r.notes || ''}`.toLowerCase();
          return hay.includes(q);
        });
      }
      const total = filtered.length;
      const items = filtered.slice(offset, offset + limit);
      res.json({ items, total, limit, offset });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });
}
