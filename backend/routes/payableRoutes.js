/**
 * Supplier payables balances, ledger, and payments.
 */
import { v4 as uuidv4 } from 'uuid';
import {
  parsePaymentAllocations,
  normalizeSupplierPayMethod,
  createSupplierPayablesService,
  isSupplierRefundAlloc,
  SUPPLIER_REFUND_ALLOC,
} from '../services/supplierPayables.js';
import { createSuppliersRepository } from '../repositories/suppliersRepository.js';
import { paymentAuditMeta } from '../auditMeta.js';
import { shopTodayKey } from '../utils/dateKey.js';

export function registerPayableRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  suppliersRepository,
  supplierPayables,
  writeAudit,
  getShopTimezone,
  isBusinessDateClosed,
  toDateKeyInTz,
}) {

  async function blockIfDateClosed(dateKey, req) {
    if ((await isBusinessDateClosed(dateKey)) && req.user?.role !== 'admin') {
      return `Cannot save: ${dateKey} is a closed business day. Ask an admin to reopen Day Close first.`;
    }
    return null;
  }

  async function blockIfTodayClosed(req) {
    return blockIfDateClosed(shopTodayKey(getShopTimezone()), req);
  }

  function mapSupplierPayment(row) {
    if (!row) return null;
    return {
      id: row.id,
      paymentNumber: row.payment_number,
      supplierId: row.supplier_id,
      supplierName: row.supplier_name,
      amount: row.amount || 0,
      method: row.method || 'cash',
      notes: row.notes || undefined,
      allocations: parsePaymentAllocations(row.allocations),
      isRefund: isSupplierRefundAlloc(row.allocations),
      createdAt: row.created_at,
    };
  }

  // ---------- Supplier payables ----------
  app.get('/api/payables/balances', attachUser, requirePage('payables'), async (req, res) => {
    try {
      if (!suppliersRepository || !supplierPayables) {
        return res.status(500).json({ error: 'Payables service unavailable' });
      }
      const withBalanceOnly = String(req.query.withBalance || '') === '1';
      const shopTz = getShopTimezone();
      const todayKey =
        typeof toDateKeyInTz === 'function'
          ? toDateKeyInTz(new Date(), shopTz)
          : new Date().toISOString().slice(0, 10);
      const suppliers = await suppliersRepository.listOrderedByName();
      const ids = suppliers.map((s) => s.id);
      const [balanceMap, unpaidRows, returnRows, payRows, aggRows] = await Promise.all([
        supplierPayables.payableBalancesForIds(suppliers),
        suppliersRepository.unpaidBySupplierIds(ids),
        suppliersRepository.returnsSumBySupplierIds(ids),
        suppliersRepository.listPaymentAmountRowsForIds(ids),
        suppliersRepository.purchaseAggForIds(ids),
      ]);
      const unpaidMap = new Map(unpaidRows.map((r) => [r.sid, Number(r.t) || 0]));
      const returnsMap = new Map(returnRows.map((r) => [r.sid, Number(r.t) || 0]));
      const aggMap = new Map(aggRows.map((r) => [r.sid, r]));
      const payBySid = new Map();
      for (const row of payRows) {
        if (!payBySid.has(row.sid)) payBySid.set(row.sid, []);
        payBySid.get(row.sid).push(row);
      }

      const candidates = [];
      for (const s of suppliers) {
        const opening = Number(s.opening_balance) || 0;
        const balance = Number(balanceMap.get(s.id)) || 0;
        const purchasesGross = Number(aggMap.get(s.id)?.amount) || 0;
        const purchasesUnpaid = unpaidMap.get(s.id) || 0;
        const returnsGross = Math.round((returnsMap.get(s.id) || 0) * 100) / 100;
        const payList = payBySid.get(s.id) || [];
        const payments = Math.round(
          payList.reduce((sum, row) => sum + (Number(row.amount) || 0), 0) * 100
        ) / 100;
        if (
          purchasesGross > 0 ||
          returnsGross > 0 ||
          payments > 0 ||
          opening > 0 ||
          Math.abs(balance) > 0.001
        ) {
          if (withBalanceOnly && Math.abs(balance) <= 0.001) continue;
          candidates.push({
            supplierId: s.id,
            supplierName: s.name,
            phone: s.phone || '',
            purchases: purchasesGross,
            purchasesUnpaid,
            returns: returnsGross,
            returnCredit: returnsGross,
            payments,
            openingBalance: opening,
            balance,
          });
        }
      }

      const agingList = await Promise.all(
        candidates.map((row) =>
          supplierPayables.supplierAgingBuckets(row.supplierId, todayKey, {
            shopTz,
            toDateKeyInTz,
          })
        )
      );
      const rows = candidates.map((row, i) => ({
        ...row,
        overdue: agingList[i]?.overdue || 0,
        aging: agingList[i],
      }));
      rows.sort((a, b) => b.balance - a.balance);
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/payables/ledger/:supplierId', attachUser, requirePage('payables'), async (req, res) => {
    try {
      if (!suppliersRepository || !supplierPayables) {
        return res.status(500).json({ error: 'Payables service unavailable' });
      }
      const supplier = await suppliersRepository.getById(req.params.supplierId);
      if (!supplier) return res.status(404).json({ error: 'Supplier not found' });

      const purchases = await suppliersRepository.listPurchasesForSupplier(supplier.id);
      const returns = await suppliersRepository.listPurchaseReturns(supplier.id);
      const payments = await suppliersRepository.listPayments(supplier.id);

      const events = [];
      const opening = Number(supplier.opening_balance) || 0;
      if (opening > 0) {
        events.push({
          id: `open-${supplier.id}`,
          type: 'opening',
          ref: 'OPEN',
          description: 'Opening balance',
          debit: opening,
          credit: 0,
          createdAt: supplier.created_at || '1970-01-01',
        });
      }

      const allocByPurchase = await supplierPayables.allocationsByPurchaseId(supplier.id);
      for (const p of purchases) {
        const allocated = allocByPurchase.get(p.id) || 0;
        const billPaid = Math.max(0, (Number(p.paid_amount) || 0) - allocated);
        events.push({
          id: `pur-${p.id}`,
          type: 'purchase',
          ref: p.purchase_number,
          description: 'Purchase',
          debit: p.total || 0,
          credit: 0,
          createdAt: p.created_at,
        });
        if (billPaid > 0.001) {
          events.push({
            id: `purpay-${p.id}`,
            type: 'payment',
            ref: p.purchase_number,
            description: 'Paid with purchase',
            debit: 0,
            credit: billPaid,
            createdAt: p.created_at,
          });
        }
      }
      for (const r of returns) {
        const creditAmt = Number(r.total) || 0;
        events.push({
          id: `prt-${r.id}`,
          type: 'return',
          ref: r.return_number,
          description: 'Purchase return',
          debit: 0,
          credit: Math.round(creditAmt * 1000) / 1000,
          createdAt: r.created_at,
        });
      }
      for (const pay of payments) {
        const refund = isSupplierRefundAlloc(pay.allocations);
        events.push({
          id: `pay-${pay.id}`,
          type: refund ? 'refund' : 'payment',
          ref: pay.payment_number,
          description: refund
            ? `Refund received (${pay.method || 'cash'})`
            : `Payment (${pay.method || 'cash'})`,
          debit: refund ? pay.amount || 0 : 0,
          credit: refund ? 0 : pay.amount || 0,
          createdAt: pay.created_at,
          paymentId: pay.id,
        });
      }
      events.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      let running = 0;
      const entries = events.map((e) => {
        running += (e.debit || 0) - (e.credit || 0);
        return { ...e, balance: Math.round(running * 1000) / 1000 };
      });

      res.json({
        supplierId: supplier.id,
        supplierName: supplier.name,
        phone: supplier.phone || '',
        company: supplier.company || '',
        email: supplier.email || undefined,
        address: supplier.address || undefined,
        openingBalance: opening,
        balance: await supplierPayables.supplierPayableBalance(supplier.id),
        entries,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/payables/payments', attachUser, requirePage('payables'), async (req, res) => {
    try {
      if (!suppliersRepository) {
        return res.status(500).json({ error: 'Payables service unavailable' });
      }
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      if (!paged) {
        // Legacy array — full history (no hard 500 ceiling).
        const rows = await suppliersRepository.listRecentPayments(null);
        return res.json(rows.map(mapSupplierPayment));
      }

      const pageLimit = limit || 100;
      const [rows, total] = await Promise.all([
        suppliersRepository.listRecentPayments(pageLimit, offset),
        suppliersRepository.countPayments(),
      ]);
      res.json({
        items: rows.map(mapSupplierPayment),
        total: Number(total) || 0,
        limit: pageLimit,
        offset,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/payables/payments', attachUser, requireAction('payables.pay'), async (req, res) => {
    try {
      if (!suppliersRepository || !supplierPayables) {
        return res.status(500).json({ error: 'Payables service unavailable' });
      }
      const dayCloseError = await blockIfTodayClosed(req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });

      const { supplierId, amount, method, notes, kind } = req.body;
      const supplier = await suppliersRepository.getById(supplierId);
      if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
      const amt = Number(amount);
      if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be greater than 0' });
      const payMethod = normalizeSupplierPayMethod(method);
      const isRefund = String(kind || '').toLowerCase() === 'refund';
      const id = uuidv4();

      let allocations = [];
      let paymentNumber;
      const payment = await suppliersRepository.transaction(async (tx) => {
        const txRepo = createSuppliersRepository(tx);
        const txPayables = createSupplierPayablesService(txRepo);
        const balance = await txPayables.supplierPayableBalance(supplierId);
        if (isRefund) {
          if (!(balance < -0.001)) {
            throw new Error('No supplier credit to refund');
          }
          const credit = Math.round(Math.abs(balance) * 100) / 100;
          if (amt > credit + 0.001) {
            throw new Error(`Amount exceeds supplier credit (${credit})`);
          }
          paymentNumber = await txRepo.nextPaymentNumber('SRF');
          return txRepo.createPayment({
            id,
            payment_number: paymentNumber,
            supplier_id: supplier.id,
            supplier_name: supplier.name,
            amount: amt,
            method: payMethod,
            notes: notes || null,
            allocations: SUPPLIER_REFUND_ALLOC,
          });
        }
        // Re-check balance inside TX to avoid concurrent overpay
        if (!(balance > 0.001)) {
          throw new Error('No outstanding payable balance');
        }
        if (amt > balance + 0.001) {
          throw new Error(`Amount exceeds payable balance (${balance})`);
        }
        paymentNumber = await txRepo.nextPaymentNumber('SPY');
        allocations = await txPayables.allocateSupplierPaymentToPurchases(supplier.id, amt);
        return txRepo.createPayment({
          id,
          payment_number: paymentNumber,
          supplier_id: supplier.id,
          supplier_name: supplier.name,
          amount: amt,
          method: payMethod,
          notes: notes || null,
          allocations: JSON.stringify(allocations),
        });
      });

      await writeAudit(req, {
        action: 'create',
        entity: isRefund ? 'supplier_refund' : 'supplier_payment',
        entityId: id,
        summary: isRefund
          ? `Supplier refund ${paymentNumber} from ${supplier.name}: ${amt} (${payMethod})`
          : `Supplier payment ${paymentNumber} to ${supplier.name}: ${amt} (${payMethod})`,
        meta: {
          ...paymentAuditMeta({
            paymentNumber,
            partyName: supplier.name,
            amount: amt,
            method: payMethod,
          }),
          allocations,
          kind: isRefund ? 'refund' : 'payment',
        },
      });
      res.status(201).json(mapSupplierPayment(payment));
    } catch (error) {
      const msg = String(error.message || '');
      const status =
        msg.includes('exceeds') ||
        msg.includes('No outstanding') ||
        msg.includes('No supplier credit') ||
        msg.includes('greater than')
          ? 400
          : 500;
      res.status(status).json({ error: error.message });
    }
  });

  app.delete(
    '/api/payables/payments/:id',
    attachUser,
    requireAction('payables.deletePayment'),
    async (req, res) => {
      try {
        if (!suppliersRepository || !supplierPayables) {
          return res.status(500).json({ error: 'Payables service unavailable' });
        }
        const row = await suppliersRepository.getPayment(req.params.id);
        if (!row) return res.status(404).json({ error: 'Payment not found' });
        const dayCloseError = await blockIfDateClosed(toDateKeyInTz(row.created_at, getShopTimezone()), req);
        if (dayCloseError) return res.status(400).json({ error: dayCloseError });

        await suppliersRepository.transaction(async (tx) => {
          const txRepo = createSuppliersRepository(tx);
          const txPayables = createSupplierPayablesService(txRepo);
          await txPayables.reverseSupplierPaymentAllocations(row.allocations);
          await txRepo.deletePayment(req.params.id);
        });

        await writeAudit(req, {
          action: 'delete',
          entity: 'supplier_payment',
          entityId: req.params.id,
          summary: `Deleted supplier payment ${row.payment_number}: ${row.amount} (${row.method || 'cash'})`,
          meta: { amount: row.amount, method: row.method },
        });
        res.json({ message: 'Supplier payment deleted' });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    }
  );

}
