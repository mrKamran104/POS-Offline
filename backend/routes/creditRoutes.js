/**
 * Customer credit balances and payments.
 */
import { v4 as uuidv4 } from 'uuid';
import {
  normalizeCreditPayMethod,
  invoiceCreditPortion,
  createCustomerCreditService,
} from '../services/customerCredit.js';
import { createCustomersRepository } from '../repositories/customersRepository.js';
import { paymentAuditMeta } from '../auditMeta.js';
import { saleReturnGross } from '../reportHelpers.js';

export function registerCreditRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  customerCredit,
  customersRepository,
  writeAudit,
  getShopTimezone,
  isBusinessDateClosed,
  toDateKeyInTz,
}) {
  // ===================== CREDIT LEDGER =====================

  function mapCreditPayment(row) {
    return {
      id: row.id,
      paymentNumber: row.payment_number,
      customerId: row.customer_id,
      customerName: row.customer_name,
      amount: row.amount,
      method: row.method || 'cash',
      notes: row.notes || undefined,
      createdAt: row.created_at,
    };
  }

  app.get('/api/credit/balances', attachUser, requirePage('credit'), async (req, res) => {
    try {
      const customers = await customersRepository.listOrderedByName();
      const rows = (
        await Promise.all(
          customers.map(async (c) => {
            const opening = Number(c.opening_balance) || 0;
            const creditSales = await customerCredit.customerCreditSales(c.id);
            const creditReturns = await customerCredit.customerCreditReturns(c.id);
            const payments = await customersRepository.sumCreditPayments(c.id);
            const balance = Math.round((opening + creditSales - creditReturns - payments) * 100) / 100;
            return {
              customerId: c.id,
              customerName: c.name,
              phone: c.phone,
              email: c.email || undefined,
              address: c.address || undefined,
              openingBalance: opening,
              creditSales,
              creditReturns,
              payments,
              balance,
            };
          })
        )
      )
        .filter(
          (r) =>
            r.creditSales > 0 ||
            r.payments > 0 ||
            r.openingBalance > 0 ||
            Math.abs(r.balance) > 0.001
        )
        .sort((a, b) => b.balance - a.balance || a.customerName.localeCompare(b.customerName));

      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/credit/ledger/:customerId', attachUser, requirePage('credit'), async (req, res) => {
    try {
      const { customerId } = req.params;
      const customer = await customersRepository.getById(customerId);
      if (!customer) return res.status(404).json({ error: 'Customer not found' });

      const invoices = (await customersRepository.listInvoicesForCustomer(customerId, { order: 'asc' }))
        .filter((inv) => invoiceCreditPortion(inv) > 0);

      const returns = await customersRepository.listCreditReturnRows(customerId);
      const payments = await customersRepository.listCreditPayments(customerId);

      /** @type {{ id: string, type: string, ref: string, description: string, debit: number, credit: number, createdAt: string, paymentId?: string }[]} */
      const entries = [];

      const opening = Number(customer.opening_balance) || 0;
      if (opening > 0) {
        entries.push({
          id: `open-${customer.id}`,
          type: 'opening',
          ref: 'OPEN',
          description: 'Opening balance',
          debit: opening,
          credit: 0,
          createdAt: customer.created_at || '1970-01-01',
        });
      }

      for (const inv of invoices) {
        const credit = invoiceCreditPortion(inv);
        const isMixed = (inv.payment_method || '') === 'mixed';
        entries.push({
          id: `inv-${inv.id}`,
          type: 'sale',
          ref: inv.invoice_number,
          description: isMixed ? 'Mixed sale (credit portion)' : 'Credit sale',
          debit: credit,
          credit: 0,
          createdAt: inv.created_at,
        });
      }
      for (const ret of returns) {
        const credit = invoiceCreditPortion(ret);
        const invTotal = Number(ret.invoice_total) || 0;
        if (credit <= 0 || invTotal <= 0) continue;
        const gross = saleReturnGross(null, {
          subtotal: ret.return_subtotal ?? ret.subtotal,
          discount: ret.return_discount ?? ret.discount,
          tax: ret.return_tax ?? ret.tax,
          total: ret.return_total ?? ret.total,
          invoice_id: ret.invoice_id,
          invoice_subtotal: ret.invoice_subtotal,
          invoice_discount: ret.invoice_discount,
          invoice_tax: ret.invoice_tax,
        });
        const creditRefund = Math.round(gross * Math.min(1, credit / invTotal) * 100) / 100;
        if (creditRefund <= 0) continue;
        entries.push({
          id: `ret-${ret.id || ret.return_id}`,
          type: 'return',
          ref: ret.return_number,
          description: 'Sale return (credit)',
          debit: 0,
          credit: creditRefund,
          createdAt: ret.created_at,
        });
      }
      for (const pay of payments) {
        entries.push({
          id: `pay-${pay.id}`,
          type: 'payment',
          ref: pay.payment_number,
          description: `Payment (${pay.method || 'cash'})`,
          debit: 0,
          credit: pay.amount,
          createdAt: pay.created_at,
          paymentId: pay.id,
        });
      }

      entries.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

      let running = 0;
      const withBalance = entries.map((e) => {
        running += e.debit - e.credit;
        return { ...e, balance: Math.round(running * 100) / 100 };
      });

      res.json({
        customerId: customer.id,
        customerName: customer.name,
        phone: customer.phone,
        email: customer.email || undefined,
        address: customer.address || undefined,
        openingBalance: opening,
        balance: await customerCredit.customerCreditBalance(customerId),
        entries: withBalance,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/credit/payments', attachUser, requireAction('credit.pay'), async (req, res) => {
    try {
      const { customerId, amount, method, notes } = req.body;
      if (!customerId) return res.status(400).json({ error: 'Customer required' });

      const shopTzForClose = getShopTimezone();
      const todayBusinessDate = toDateKeyInTz(new Date().toISOString(), shopTzForClose);
      if (await isBusinessDateClosed(todayBusinessDate) && req.user.role !== 'admin') {
        return res.status(400).json({
          error: `Cannot save: ${todayBusinessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
        });
      }

      const customer = await customersRepository.getById(customerId);
      if (!customer) return res.status(404).json({ error: 'Customer not found' });

      const payAmount = Number(amount);
      if (!payAmount || payAmount <= 0) {
        return res.status(400).json({ error: 'Amount must be greater than zero' });
      }

      const id = uuidv4();
      const payMethod = normalizeCreditPayMethod(method);
      let paymentNumber;
      // Re-check the balance inside the same transaction as the insert so two
      // near-simultaneous payment requests can't both pass the same stale balance check.
      const payment = await customersRepository.transaction(async (tx) => {
        const txRepo = createCustomersRepository(tx);
        const txCredit = createCustomerCreditService(txRepo);
        const balance = await txCredit.customerCreditBalance(customerId);
        if (!(balance > 0.001)) {
          throw new Error('No outstanding credit balance to collect');
        }
        if (payAmount > balance + 0.001) {
          throw new Error(`Payment exceeds balance (${balance.toFixed(2)})`);
        }
        paymentNumber = await txRepo.nextCreditPaymentNumber('CRP');
        return txRepo.createCreditPayment({
          id,
          payment_number: paymentNumber,
          customer_id: customerId,
          customer_name: customer.name,
          amount: Math.round(payAmount * 100) / 100,
          method: payMethod,
          notes: notes?.trim() || null,
        });
      });

      await writeAudit(req, {
        action: 'create',
        entity: 'credit_payment',
        entityId: id,
        summary: `Credit payment ${paymentNumber} for ${customer.name}: ${payAmount} (${payMethod})`,
        meta: paymentAuditMeta({
          paymentNumber,
          partyName: customer.name,
          amount: payAmount,
          method: payMethod,
        }),
      });
      res.status(201).json(mapCreditPayment(payment));
    } catch (error) {
      const status = /balance|outstanding|closed business day/i.test(error.message) ? 400 : 500;
      res.status(status).json({ error: error.message });
    }
  });

  app.delete('/api/credit/payments/:id', attachUser, requireAction('credit.deletePayment'), async (req, res) => {
    try {
      const existing = await customersRepository.getCreditPayment(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Payment not found' });

      const shopTz = getShopTimezone();
      const businessDate = toDateKeyInTz(existing.created_at, shopTz);
      if (await isBusinessDateClosed(businessDate) && req.user.role !== 'admin') {
        return res.status(400).json({
          error: `Cannot delete: ${businessDate} is a closed business day. Ask an admin to reopen Day Close first.`,
        });
      }

      await customersRepository.deleteCreditPayment(req.params.id);
      await writeAudit(req, {
        action: 'delete',
        entity: 'credit_payment',
        entityId: req.params.id,
        summary: `Deleted credit payment ${existing.payment_number}`,
        meta: paymentAuditMeta({
          paymentNumber: existing.payment_number,
          partyName: existing.customer_name,
          amount: existing.amount,
          method: existing.method,
        }),
      });
      res.json({ message: 'Credit payment deleted' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

}
