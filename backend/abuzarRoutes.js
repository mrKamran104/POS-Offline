/**
 * Abuzar-style modules: purchase returns, payables, stock adjust,
 * expenses, quotations, price list, and computed reports.
 */
import { writeAudit } from './audit.js';
import { getDefaultReorderLevel, isProductLowStock } from './stockAlerts.js';

export function registerAbuzarRoutes(app, db, {
  attachUser,
  requireAdmin,
  requirePage,
  requireAction,
  canPerformAction,
  uuidv4,
  toDateKeyInTz,
}) {
  function nextNumber(table, prefix) {
    const countResult = db.prepare(`SELECT COUNT(*) as count FROM ${table}`).get();
    return `${prefix}-${String(countResult.count + 1).padStart(6, '0')}`;
  }

  function mapPurchaseReturn(row) {
    if (!row) return null;
    return {
      id: row.id,
      returnNumber: row.return_number,
      purchaseId: row.purchase_id || undefined,
      purchaseNumber: row.purchase_number || undefined,
      supplierId: row.supplier_id || undefined,
      supplierName: row.supplier_name,
      items: JSON.parse(row.items || '[]'),
      subtotal: row.subtotal || 0,
      discount: row.discount || 0,
      total: row.total || 0,
      notes: row.notes || undefined,
      createdAt: row.created_at,
    };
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
      createdAt: row.created_at,
    };
  }

  function mapStockAdjustment(row) {
    if (!row) return null;
    return {
      id: row.id,
      adjustmentNumber: row.adjustment_number,
      productId: row.product_id,
      productName: row.product_name,
      quantityDelta: row.quantity_delta || 0,
      reason: row.reason || 'adjustment',
      notes: row.notes || undefined,
      createdAt: row.created_at,
    };
  }

  function mapExpense(row) {
    if (!row) return null;
    return {
      id: row.id,
      expenseNumber: row.expense_number,
      category: row.category || 'misc',
      description: row.description || '',
      amount: row.amount || 0,
      method: row.method || 'cash',
      expenseDate: row.expense_date,
      notes: row.notes || undefined,
      createdAt: row.created_at,
    };
  }

  function mapQuotation(row) {
    if (!row) return null;
    return {
      id: row.id,
      quotationNumber: row.quotation_number,
      customerId: row.customer_id || undefined,
      customerName: row.customer_name || 'Walk-in',
      items: JSON.parse(row.items || '[]'),
      subtotal: row.subtotal || 0,
      discount: row.discount || 0,
      total: row.total || 0,
      notes: row.notes || undefined,
      status: row.status || 'open',
      convertedInvoiceId: row.converted_invoice_id || undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function supplierPayableBalance(supplierId) {
    // Unpaid purchase portion = total - paid_amount (cash paid at purchase time)
    const purchases = db
      .prepare(
        `SELECT COALESCE(SUM(total - COALESCE(paid_amount, 0)), 0) as t
         FROM purchases WHERE supplier_id = ?`
      )
      .get(supplierId)?.t || 0;
    const returns = db
      .prepare('SELECT COALESCE(SUM(total), 0) as t FROM purchase_returns WHERE supplier_id = ?')
      .get(supplierId)?.t || 0;
    const payments = db
      .prepare('SELECT COALESCE(SUM(amount), 0) as t FROM supplier_payments WHERE supplier_id = ?')
      .get(supplierId)?.t || 0;
    return Math.max(0, purchases - returns - payments);
  }

  // ---------- Purchase returns ----------
  app.get('/api/purchase-returns', attachUser, requirePage('purchaseReturns'), (req, res) => {
    try {
      const rows = db.prepare('SELECT * FROM purchase_returns ORDER BY created_at DESC').all();
      res.json(rows.map(mapPurchaseReturn));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/purchase-returns', attachUser, requireAction('purchaseReturns.create'), (req, res) => {
    try {
      const { purchaseId, supplierId, supplierName, items, subtotal, discount, total, notes } =
        req.body;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Add at least one item' });
      }

      let purchaseNumber = req.body.purchaseNumber || null;
      let resolvedSupplierId = supplierId || null;
      let resolvedSupplierName = supplierName || 'Supplier';

      if (purchaseId) {
        const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId);
        if (!purchase) return res.status(404).json({ error: 'Purchase not found' });
        purchaseNumber = purchase.purchase_number;
        resolvedSupplierId = purchase.supplier_id;
        resolvedSupplierName = purchase.supplier_name;
      }

      const id = uuidv4();
      const returnNumber = nextNumber('purchase_returns', 'PRT');

      const tx = db.transaction(() => {
        db.prepare(
          `INSERT INTO purchase_returns (
            id, return_number, purchase_id, purchase_number, supplier_id, supplier_name,
            items, subtotal, discount, total, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          returnNumber,
          purchaseId || null,
          purchaseNumber,
          resolvedSupplierId,
          resolvedSupplierName,
          JSON.stringify(items),
          subtotal || 0,
          discount || 0,
          total || 0,
          notes || null
        );

        for (const item of items) {
          const qty = Number(item.quantity) || 0;
          if (qty <= 0 || !item.productId) continue;
          const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
          if (!product) throw new Error(`Item not found: ${item.productName || item.productId}`);
          if ((product.stock || 0) < qty) {
            throw new Error(`Insufficient stock for ${product.name}`);
          }
          db.prepare(
            `UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?`
          ).run(qty, item.productId);
        }
      });
      tx();
      writeAudit(db, req, {
        action: 'create',
        entity: 'purchase_return',
        entityId: id,
        summary: `Purchase return ${returnNumber}`,
      });
      res.status(201).json(mapPurchaseReturn(db.prepare('SELECT * FROM purchase_returns WHERE id = ?').get(id)));
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });

  app.delete(
    '/api/purchase-returns/:id',
    attachUser,
    requireAction('purchaseReturns.delete'),
    (req, res) => {
      try {
        const row = db.prepare('SELECT * FROM purchase_returns WHERE id = ?').get(req.params.id);
        if (!row) return res.status(404).json({ error: 'Purchase return not found' });
        const items = JSON.parse(row.items || '[]');
        const tx = db.transaction(() => {
          for (const item of items) {
            const qty = Number(item.quantity) || 0;
            if (qty <= 0 || !item.productId) continue;
            db.prepare(
              `UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?`
            ).run(qty, item.productId);
          }
          db.prepare('DELETE FROM purchase_returns WHERE id = ?').run(req.params.id);
        });
        tx();
        writeAudit(db, req, {
          action: 'delete',
          entity: 'purchase_return',
          entityId: req.params.id,
          summary: `Deleted purchase return ${row.return_number}`,
        });
        res.json({ message: 'Purchase return deleted and stock restored' });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  // ---------- Supplier payables ----------
  app.get('/api/payables/balances', attachUser, requirePage('payables'), (req, res) => {
    try {
      const suppliers = db.prepare('SELECT * FROM suppliers ORDER BY name').all();
      const rows = [];
      for (const s of suppliers) {
        const purchasesGross =
          db.prepare('SELECT COALESCE(SUM(total), 0) as t FROM purchases WHERE supplier_id = ?').get(s.id)
            ?.t || 0;
        const purchasesUnpaid =
          db
            .prepare(
              `SELECT COALESCE(SUM(total - COALESCE(paid_amount, 0)), 0) as t
               FROM purchases WHERE supplier_id = ?`
            )
            .get(s.id)?.t || 0;
        const returns =
          db
            .prepare('SELECT COALESCE(SUM(total), 0) as t FROM purchase_returns WHERE supplier_id = ?')
            .get(s.id)?.t || 0;
        const payments =
          db
            .prepare('SELECT COALESCE(SUM(amount), 0) as t FROM supplier_payments WHERE supplier_id = ?')
            .get(s.id)?.t || 0;
        const balance = Math.max(0, purchasesUnpaid - returns - payments);
        if (purchasesGross > 0 || returns > 0 || payments > 0) {
          rows.push({
            supplierId: s.id,
            supplierName: s.name,
            phone: s.phone || '',
            purchases: purchasesGross,
            returns,
            payments,
            balance,
          });
        }
      }
      rows.sort((a, b) => b.balance - a.balance);
      res.json(rows);
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/payables/ledger/:supplierId', attachUser, requirePage('payables'), (req, res) => {
    try {
      const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(req.params.supplierId);
      if (!supplier) return res.status(404).json({ error: 'Supplier not found' });

      const purchases = db
        .prepare('SELECT * FROM purchases WHERE supplier_id = ? ORDER BY created_at')
        .all(supplier.id);
      const returns = db
        .prepare('SELECT * FROM purchase_returns WHERE supplier_id = ? ORDER BY created_at')
        .all(supplier.id);
      const payments = db
        .prepare('SELECT * FROM supplier_payments WHERE supplier_id = ? ORDER BY created_at')
        .all(supplier.id);

      const events = [];
      for (const p of purchases) {
        const unpaid = Math.max(0, (p.total || 0) - (p.paid_amount || 0));
        const paidAtBill = Math.max(0, p.paid_amount || 0);
        events.push({
          id: `pur-${p.id}`,
          type: 'purchase',
          ref: p.purchase_number,
          description: 'Purchase',
          debit: p.total || 0,
          credit: 0,
          createdAt: p.created_at,
        });
        if (paidAtBill > 0) {
          events.push({
            id: `purpay-${p.id}`,
            type: 'payment',
            ref: p.purchase_number,
            description: 'Paid with purchase',
            debit: 0,
            credit: paidAtBill,
            createdAt: p.created_at,
          });
        }
        void unpaid;
      }
      for (const r of returns) {
        events.push({
          id: `prt-${r.id}`,
          type: 'return',
          ref: r.return_number,
          description: 'Purchase return',
          debit: 0,
          credit: r.total || 0,
          createdAt: r.created_at,
        });
      }
      for (const pay of payments) {
        events.push({
          id: `pay-${pay.id}`,
          type: 'payment',
          ref: pay.payment_number,
          description: `Payment (${pay.method || 'cash'})`,
          debit: 0,
          credit: pay.amount || 0,
          createdAt: pay.created_at,
          paymentId: pay.id,
        });
      }
      events.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
      let running = 0;
      const entries = events.map((e) => {
        running += (e.debit || 0) - (e.credit || 0);
        return { ...e, balance: running };
      });

      res.json({
        supplierId: supplier.id,
        supplierName: supplier.name,
        phone: supplier.phone || '',
        balance: supplierPayableBalance(supplier.id),
        entries,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/payables/payments', attachUser, requirePage('payables'), (req, res) => {
    try {
      const rows = db.prepare('SELECT * FROM supplier_payments ORDER BY created_at DESC').all();
      res.json(rows.map(mapSupplierPayment));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/payables/payments', attachUser, requireAction('payables.pay'), (req, res) => {
    try {
      const { supplierId, amount, method, notes } = req.body;
      const supplier = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(supplierId);
      if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
      const amt = Number(amount);
      if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be greater than 0' });
      const balance = supplierPayableBalance(supplierId);
      if (amt > balance + 0.001) {
        return res.status(400).json({ error: `Amount exceeds payable balance (${balance})` });
      }
      const id = uuidv4();
      const paymentNumber = nextNumber('supplier_payments', 'SPY');
      db.prepare(
        `INSERT INTO supplier_payments (id, payment_number, supplier_id, supplier_name, amount, method, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(id, paymentNumber, supplier.id, supplier.name, amt, method || 'cash', notes || null);
      writeAudit(db, req, {
        action: 'create',
        entity: 'supplier_payment',
        entityId: id,
        summary: `Supplier payment ${paymentNumber} to ${supplier.name}`,
      });
      res.status(201).json(mapSupplierPayment(db.prepare('SELECT * FROM supplier_payments WHERE id = ?').get(id)));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete(
    '/api/payables/payments/:id',
    attachUser,
    requireAction('payables.deletePayment'),
    (req, res) => {
      try {
        const row = db.prepare('SELECT * FROM supplier_payments WHERE id = ?').get(req.params.id);
        if (!row) return res.status(404).json({ error: 'Payment not found' });
        db.prepare('DELETE FROM supplier_payments WHERE id = ?').run(req.params.id);
        writeAudit(db, req, {
          action: 'delete',
          entity: 'supplier_payment',
          entityId: req.params.id,
          summary: `Deleted supplier payment ${row.payment_number}`,
        });
        res.json({ message: 'Supplier payment deleted' });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  // ---------- Stock adjustments ----------
  app.get('/api/stock-adjustments', attachUser, requirePage('stockAdjust'), (req, res) => {
    try {
      const rows = db.prepare('SELECT * FROM stock_adjustments ORDER BY created_at DESC LIMIT 500').all();
      res.json(rows.map(mapStockAdjustment));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/stock-adjustments', attachUser, requireAction('stockAdjust.create'), (req, res) => {
    try {
      const { productId, quantityDelta, reason, notes } = req.body;
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      if (!product) return res.status(404).json({ error: 'Product not found' });
      const delta = Number(quantityDelta);
      if (!delta || Number.isNaN(delta)) {
        return res.status(400).json({ error: 'Quantity delta required (use + or −)' });
      }
      const nextStock = (product.stock || 0) + delta;
      if (nextStock < 0) return res.status(400).json({ error: 'Stock cannot go below zero' });

      const id = uuidv4();
      const adjustmentNumber = nextNumber('stock_adjustments', 'ADJ');
      const tx = db.transaction(() => {
        db.prepare(
          `INSERT INTO stock_adjustments (
            id, adjustment_number, product_id, product_name, quantity_delta, reason, notes
          ) VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          id,
          adjustmentNumber,
          product.id,
          product.name,
          delta,
          reason || 'adjustment',
          notes || null
        );
        db.prepare(
          `UPDATE products SET stock = ?, updated_at = datetime('now') WHERE id = ?`
        ).run(nextStock, product.id);
      });
      tx();
      writeAudit(db, req, {
        action: 'create',
        entity: 'stock_adjustment',
        entityId: id,
        summary: `Stock adjust ${adjustmentNumber}: ${product.name} ${delta > 0 ? '+' : ''}${delta}`,
      });
      res.status(201).json(mapStockAdjustment(db.prepare('SELECT * FROM stock_adjustments WHERE id = ?').get(id)));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete(
    '/api/stock-adjustments/:id',
    attachUser,
    requireAction('stockAdjust.delete'),
    (req, res) => {
      try {
        const row = db.prepare('SELECT * FROM stock_adjustments WHERE id = ?').get(req.params.id);
        if (!row) return res.status(404).json({ error: 'Adjustment not found' });
        const delta = Number(row.quantity_delta) || 0;
        const tx = db.transaction(() => {
          db.prepare(
            `UPDATE products SET stock = MAX(0, stock - ?), updated_at = datetime('now') WHERE id = ?`
          ).run(delta, row.product_id);
          db.prepare('DELETE FROM stock_adjustments WHERE id = ?').run(req.params.id);
        });
        tx();
        writeAudit(db, req, {
          action: 'delete',
          entity: 'stock_adjustment',
          entityId: req.params.id,
          summary: `Deleted stock adjust ${row.adjustment_number}`,
        });
        res.json({ message: 'Adjustment deleted and stock reversed' });
      } catch (error) {
        res.status(500).json({ error: error.message });
      }
    }
  );

  // ---------- Expenses ----------
  app.get('/api/expenses', attachUser, requirePage('expenses'), (req, res) => {
    try {
      const rows = db.prepare('SELECT * FROM expenses ORDER BY expense_date DESC, created_at DESC').all();
      res.json(rows.map(mapExpense));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/expenses', attachUser, requireAction('expenses.create'), (req, res) => {
    try {
      const { category, description, amount, method, expenseDate, notes } = req.body;
      const amt = Number(amount);
      if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be greater than 0' });
      const id = uuidv4();
      const expenseNumber = nextNumber('expenses', 'EXP');
      const date =
        typeof expenseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expenseDate)
          ? expenseDate
          : new Date().toISOString().slice(0, 10);
      db.prepare(
        `INSERT INTO expenses (
          id, expense_number, category, description, amount, method, expense_date, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        id,
        expenseNumber,
        category || 'misc',
        description || '',
        amt,
        method || 'cash',
        date,
        notes || null
      );
      writeAudit(db, req, {
        action: 'create',
        entity: 'expense',
        entityId: id,
        summary: `Expense ${expenseNumber}: ${category || 'misc'} ${amt}`,
      });
      res.status(201).json(mapExpense(db.prepare('SELECT * FROM expenses WHERE id = ?').get(id)));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/expenses/:id', attachUser, requireAction('expenses.delete'), (req, res) => {
    try {
      const row = db.prepare('SELECT * FROM expenses WHERE id = ?').get(req.params.id);
      if (!row) return res.status(404).json({ error: 'Expense not found' });
      db.prepare('DELETE FROM expenses WHERE id = ?').run(req.params.id);
      writeAudit(db, req, {
        action: 'delete',
        entity: 'expense',
        entityId: req.params.id,
        summary: `Deleted expense ${row.expense_number}`,
      });
      res.json({ message: 'Expense deleted' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // ---------- Quotations ----------
  app.get('/api/quotations', attachUser, requirePage('quotations'), (req, res) => {
    try {
      const rows = db.prepare('SELECT * FROM quotations ORDER BY created_at DESC').all();
      res.json(rows.map(mapQuotation));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/quotations', attachUser, requireAction('quotations.create'), (req, res) => {
    try {
      const { customerId, customerName, items, subtotal, discount, total, notes } = req.body;
      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Add at least one item' });
      }
      const id = uuidv4();
      const quotationNumber = nextNumber('quotations', 'QTN');
      db.prepare(
        `INSERT INTO quotations (
          id, quotation_number, customer_id, customer_name, items, subtotal, discount, total, notes, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`
      ).run(
        id,
        quotationNumber,
        customerId || null,
        customerName || 'Walk-in',
        JSON.stringify(items),
        subtotal || 0,
        discount || 0,
        total || 0,
        notes || null
      );
      writeAudit(db, req, {
        action: 'create',
        entity: 'quotation',
        entityId: id,
        summary: `Quotation ${quotationNumber}`,
      });
      res.status(201).json(mapQuotation(db.prepare('SELECT * FROM quotations WHERE id = ?').get(id)));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/quotations/:id', attachUser, requireAction('quotations.edit'), (req, res) => {
    try {
      const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Quotation not found' });
      if (existing.status === 'converted') {
        return res.status(400).json({ error: 'Converted quotation cannot be edited' });
      }
      const { customerId, customerName, items, subtotal, discount, total, notes } = req.body;
      db.prepare(
        `UPDATE quotations SET
          customer_id = ?, customer_name = ?, items = ?, subtotal = ?, discount = ?, total = ?,
          notes = ?, updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        customerId || null,
        customerName || existing.customer_name,
        JSON.stringify(items || JSON.parse(existing.items || '[]')),
        subtotal ?? existing.subtotal,
        discount ?? existing.discount,
        total ?? existing.total,
        notes ?? existing.notes,
        req.params.id
      );
      writeAudit(db, req, {
        action: 'update',
        entity: 'quotation',
        entityId: req.params.id,
        summary: `Updated quotation ${existing.quotation_number}`,
      });
      res.json(mapQuotation(db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id)));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/quotations/:id', attachUser, requireAction('quotations.delete'), (req, res) => {
    try {
      const existing = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Quotation not found' });
      db.prepare('DELETE FROM quotations WHERE id = ?').run(req.params.id);
      writeAudit(db, req, {
        action: 'delete',
        entity: 'quotation',
        entityId: req.params.id,
        summary: `Deleted quotation ${existing.quotation_number}`,
      });
      res.json({ message: 'Quotation deleted' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post(
    '/api/quotations/:id/convert',
    attachUser,
    requireAction('quotations.convert'),
    (req, res) => {
      try {
        const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
        if (!q) return res.status(404).json({ error: 'Quotation not found' });
        if (q.status === 'converted') {
          return res.status(400).json({ error: 'Already converted' });
        }
        const items = JSON.parse(q.items || '[]');
        if (!items.length) return res.status(400).json({ error: 'Quotation has no items' });

        const countResult = db.prepare('SELECT COUNT(*) as count FROM invoices').get();
        const invoiceNumber = `INV-${String(countResult.count + 1).padStart(6, '0')}`;
        const invoiceId = uuidv4();
        let profit = 0;
        const invoiceItems = items.map((item) => {
          const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
          const cost = product?.cost_price ?? item.costPrice ?? 0;
          const sell = Number(item.sellingPrice) || 0;
          const qty = Number(item.quantity) || 0;
          const lineTotal = Number(item.total) || sell * qty;
          profit += (sell - cost) * qty;
          return {
            productId: item.productId,
            productName: item.productName || product?.name || 'Item',
            quantity: qty,
            costPrice: cost,
            sellingPrice: sell,
            total: lineTotal,
          };
        });

        const discount = q.discount || 0;
        const subtotal = q.subtotal || invoiceItems.reduce((s, i) => s + i.total, 0);
        const taxable = Math.max(0, Math.round((subtotal - discount) * 100) / 100);

        let taxEnabled = false;
        let taxRate = 0;
        try {
          const invSettings = db.prepare('SELECT template_config FROM invoice_settings LIMIT 1').get();
          const tpl = invSettings?.template_config ? JSON.parse(invSettings.template_config) : {};
          taxEnabled = Boolean(tpl.taxEnabled);
          taxRate = taxEnabled ? Math.max(0, Math.min(100, Number(tpl.taxRatePercent) || 0)) : 0;
        } catch {
          /* ignore bad template JSON */
        }
        const tax =
          taxEnabled && taxRate > 0
            ? Math.round(((taxable * taxRate) / 100) * 100) / 100
            : 0;
        const total = Math.round((taxable + tax) * 100) / 100;
        profit = Math.round((profit - discount) * 100) / 100;

        const tx = db.transaction(() => {
          for (const item of invoiceItems) {
            const product = db.prepare('SELECT * FROM products WHERE id = ?').get(item.productId);
            if (!product) throw new Error(`Item not found: ${item.productName}`);
            if ((product.stock || 0) < item.quantity) {
              throw new Error(`Insufficient stock for ${product.name}`);
            }
            db.prepare(
              `UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?`
            ).run(item.quantity, item.productId);
          }
          db.prepare(
            `INSERT INTO invoices (
              id, invoice_number, customer_id, customer_name, items, subtotal, discount, tax, total, profit,
              payment_method, cash_amount, card_amount, credit_amount,
              bank_amount, cheque_amount, jazzcash_amount, easypaisa_amount, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'cash', ?, 0, 0, 0, 0, 0, 0, ?)`
          ).run(
            invoiceId,
            invoiceNumber,
            q.customer_id,
            q.customer_name,
            JSON.stringify(invoiceItems),
            subtotal,
            discount,
            tax,
            total,
            profit,
            total,
            q.notes || `From quotation ${q.quotation_number}`
          );
          db.prepare(
            `UPDATE quotations SET status = 'converted', converted_invoice_id = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).run(invoiceId, q.id);
        });
        tx();

        const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
        writeAudit(db, req, {
          action: 'convert',
          entity: 'quotation',
          entityId: q.id,
          summary: `Converted quotation ${q.quotation_number} to ${invoiceNumber}`,
          meta: { invoiceId },
        });
        res.status(201).json({
          quotation: mapQuotation(db.prepare('SELECT * FROM quotations WHERE id = ?').get(q.id)),
          invoice: {
            id: invoice.id,
            invoiceNumber: invoice.invoice_number,
            customerId: invoice.customer_id || undefined,
            customerName: invoice.customer_name,
            items: JSON.parse(invoice.items || '[]'),
            subtotal: invoice.subtotal,
            discount: invoice.discount,
            tax: invoice.tax ?? 0,
            total: invoice.total,
            profit: invoice.profit,
            paymentMethod: invoice.payment_method,
            cashAmount: invoice.cash_amount,
            cardAmount: invoice.card_amount,
            creditAmount: invoice.credit_amount,
            createdAt: invoice.created_at,
            notes: invoice.notes || undefined,
          },
        });
      } catch (error) {
        res.status(400).json({ error: error.message });
      }
    }
  );

  // ---------- Price list bulk update ----------
  app.put('/api/price-list', attachUser, requireAction('priceList.update'), (req, res) => {
    try {
      const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
      if (!updates.length) return res.status(400).json({ error: 'No price updates provided' });

      const tx = db.transaction(() => {
        let changed = 0;
        for (const u of updates) {
          if (!u.productId) continue;
          const product = db.prepare('SELECT * FROM products WHERE id = ?').get(u.productId);
          if (!product) continue;
          const cost =
            u.costPrice != null && u.costPrice !== '' ? Number(u.costPrice) : product.cost_price;
          const sell =
            u.sellingPrice != null && u.sellingPrice !== ''
              ? Number(u.sellingPrice)
              : product.selling_price;
          const wholesale =
            u.wholesalePrice != null && u.wholesalePrice !== ''
              ? Number(u.wholesalePrice)
              : product.wholesale_price;
          db.prepare(
            `UPDATE products SET cost_price = ?, selling_price = ?, wholesale_price = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).run(cost || 0, sell || 0, wholesale || 0, u.productId);
          changed += 1;
        }
        return changed;
      });
      const changed = tx();
      writeAudit(db, req, {
        action: 'update',
        entity: 'price_list',
        entityId: null,
        summary: `Updated price list (${changed} item(s))`,
        meta: { changed },
      });
      res.json({ message: `Updated ${changed} item(s)`, changed });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // ---------- Reports (computed) ----------
  app.get('/api/reports/stock', attachUser, requirePage('stockReport'), (req, res) => {
    try {
      const products = db.prepare('SELECT * FROM products ORDER BY name').all();
      const defaultReorder = getDefaultReorderLevel(db);
      const filter = req.query.filter || 'all'; // all | low | out | dead | expired | expiring
      const deadDays = Math.max(1, Math.min(3650, Number(req.query.deadDays) || 90));
      const expiryDays = Math.max(1, Math.min(3650, Number(req.query.expiryDays) || 30));
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const todayKey = today.toISOString().slice(0, 10);
      const soonLimit = new Date(today);
      soonLimit.setDate(soonLimit.getDate() + expiryDays);
      const soonKey = soonLimit.toISOString().slice(0, 10);

      let soldRecently = new Set();
      if (filter === 'dead') {
        const since = new Date();
        since.setDate(since.getDate() - deadDays);
        const sinceKey = since.toISOString().slice(0, 10);
        const invoices = db.prepare('SELECT items, created_at FROM invoices').all();
        for (const inv of invoices) {
          if (String(inv.created_at).slice(0, 10) < sinceKey) continue;
          for (const item of JSON.parse(inv.items || '[]')) {
            if (item.productId) soldRecently.add(item.productId);
          }
        }
      }
      let rows = products.map((p) => {
        const stock = p.stock || 0;
        const cost = p.cost_price || 0;
        const sell = p.selling_price || 0;
        const expiryRaw = p.expiry_date ? String(p.expiry_date).slice(0, 10) : null;
        const expired = Boolean(expiryRaw && expiryRaw < todayKey);
        const expiring =
          Boolean(expiryRaw) && !expired && expiryRaw <= soonKey && stock > 0;
        return {
          id: p.id,
          name: p.name,
          sku: p.sku || '',
          barcode: p.barcode || '',
          category: p.category || '',
          unit: p.unit || '',
          stock,
          costPrice: cost,
          sellingPrice: sell,
          stockValue: stock * cost,
          retailValue: stock * sell,
          low: isProductLowStock(stock, p.reorder_level, defaultReorder),
          out: stock <= 0,
          dead: filter === 'dead' ? stock > 0 && !soldRecently.has(p.id) : false,
          expiryDate: expiryRaw,
          expired,
          expiring,
          batchNo: p.batch_no || '',
        };
      });
      if (filter === 'low') rows = rows.filter((r) => r.low);
      if (filter === 'out') rows = rows.filter((r) => r.out);
      if (filter === 'dead') rows = rows.filter((r) => r.dead);
      if (filter === 'expired') rows = rows.filter((r) => r.expired && r.stock > 0);
      if (filter === 'expiring') {
        rows = rows.filter((r) => r.expiring);
        rows.sort((a, b) => String(a.expiryDate || '').localeCompare(String(b.expiryDate || '')));
      }
      const totals = rows.reduce(
        (acc, r) => {
          acc.qty += r.stock;
          acc.stockValue += r.stockValue;
          acc.retailValue += r.retailValue;
          return acc;
        },
        { qty: 0, stockValue: 0, retailValue: 0 }
      );
      res.json({ filter, deadDays, expiryDays, rows, totals, count: rows.length });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/stock-ledger', attachUser, requirePage('stockReport'), (req, res) => {
    try {
      const productId = req.query.productId;
      if (!productId) return res.status(400).json({ error: 'productId required' });
      const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId);
      if (!product) return res.status(404).json({ error: 'Product not found' });
      const from = req.query.from || null;
      const to = req.query.to || null;
      const movements = [];

      for (const p of db.prepare('SELECT * FROM purchases').all()) {
        const day = String(p.created_at).slice(0, 10);
        if (from && day < from) continue;
        if (to && day > to) continue;
        for (const item of JSON.parse(p.items || '[]')) {
          if (item.productId !== productId) continue;
          const qty = Number(item.quantity) || 0;
          if (!qty) continue;
          movements.push({
            at: p.created_at,
            type: 'purchase',
            ref: p.purchase_number,
            qtyIn: qty,
            qtyOut: 0,
            note: p.supplier_name || '',
          });
        }
      }
      for (const r of db.prepare('SELECT * FROM purchase_returns').all()) {
        const day = String(r.created_at).slice(0, 10);
        if (from && day < from) continue;
        if (to && day > to) continue;
        for (const item of JSON.parse(r.items || '[]')) {
          if (item.productId !== productId) continue;
          const qty = Number(item.quantity) || 0;
          if (!qty) continue;
          movements.push({
            at: r.created_at,
            type: 'purchase_return',
            ref: r.return_number,
            qtyIn: 0,
            qtyOut: qty,
            note: r.supplier_name || '',
          });
        }
      }
      for (const inv of db.prepare('SELECT * FROM invoices').all()) {
        const day = String(inv.created_at).slice(0, 10);
        if (from && day < from) continue;
        if (to && day > to) continue;
        for (const item of JSON.parse(inv.items || '[]')) {
          if (item.productId !== productId) continue;
          const qty = Number(item.quantity) || 0;
          if (!qty) continue;
          movements.push({
            at: inv.created_at,
            type: 'sale',
            ref: inv.invoice_number,
            qtyIn: 0,
            qtyOut: qty,
            note: inv.customer_name || '',
          });
        }
      }
      for (const r of db.prepare('SELECT * FROM returns').all()) {
        const day = String(r.created_at).slice(0, 10);
        if (from && day < from) continue;
        if (to && day > to) continue;
        for (const item of JSON.parse(r.items || '[]')) {
          if (item.productId !== productId) continue;
          const qty = Number(item.quantity) || 0;
          if (!qty) continue;
          movements.push({
            at: r.created_at,
            type: 'sale_return',
            ref: r.return_number,
            qtyIn: qty,
            qtyOut: 0,
            note: r.customer_name || '',
          });
        }
      }
      for (const a of db.prepare('SELECT * FROM stock_adjustments').all()) {
        if (a.product_id !== productId) continue;
        const day = String(a.created_at).slice(0, 10);
        if (from && day < from) continue;
        if (to && day > to) continue;
        const delta = Number(a.quantity_delta) || 0;
        if (!delta) continue;
        movements.push({
          at: a.created_at,
          type: 'adjustment',
          ref: a.reason || 'adjust',
          qtyIn: delta > 0 ? delta : 0,
          qtyOut: delta < 0 ? Math.abs(delta) : 0,
          note: a.notes || '',
        });
      }

      movements.sort((a, b) => String(a.at).localeCompare(String(b.at)));
      let balance = 0;
      const rows = movements.map((m) => {
        balance += m.qtyIn - m.qtyOut;
        return { ...m, balance };
      });

      res.json({
        product: {
          id: product.id,
          name: product.name,
          sku: product.sku || '',
          stock: product.stock || 0,
        },
        from,
        to,
        rows,
        closingBalance: balance,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/purchases', attachUser, requirePage('purchaseReport'), (req, res) => {
    try {
      const from = req.query.from || null;
      const to = req.query.to || null;
      const supplierId = req.query.supplierId || null;
      let purchases = db.prepare('SELECT * FROM purchases ORDER BY created_at DESC').all();
      if (supplierId) purchases = purchases.filter((p) => p.supplier_id === supplierId);
      if (from) purchases = purchases.filter((p) => String(p.created_at).slice(0, 10) >= from);
      if (to) purchases = purchases.filter((p) => String(p.created_at).slice(0, 10) <= to);

      const rows = purchases.map((p) => {
        const items = JSON.parse(p.items || '[]');
        return {
          id: p.id,
          purchaseNumber: p.purchase_number,
          supplierId: p.supplier_id || undefined,
          supplierName: p.supplier_name,
          itemCount: items.length,
          items,
          subtotal: p.subtotal || 0,
          discount: p.discount || 0,
          total: p.total || 0,
          createdAt: p.created_at,
        };
      });
      const bySupplier = {};
      for (const r of rows) {
        const key = r.supplierName || 'Unknown';
        if (!bySupplier[key]) bySupplier[key] = { supplierName: key, count: 0, total: 0 };
        bySupplier[key].count += 1;
        bySupplier[key].total += r.total;
      }
      const totals = {
        count: rows.length,
        total: rows.reduce((s, r) => s + r.total, 0),
      };
      res.json({ from, to, rows, bySupplier: Object.values(bySupplier), totals });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/purchase-returns', attachUser, requirePage('purchaseReport'), (req, res) => {
    try {
      const from = req.query.from || null;
      const to = req.query.to || null;
      const supplierId = req.query.supplierId || null;
      let rowsDb = db.prepare('SELECT * FROM purchase_returns ORDER BY created_at DESC').all();
      if (supplierId) rowsDb = rowsDb.filter((r) => r.supplier_id === supplierId);
      if (from) rowsDb = rowsDb.filter((r) => String(r.created_at).slice(0, 10) >= from);
      if (to) rowsDb = rowsDb.filter((r) => String(r.created_at).slice(0, 10) <= to);
      const rows = rowsDb.map((r) => {
        const items = JSON.parse(r.items || '[]');
        return {
          id: r.id,
          returnNumber: r.return_number,
          purchaseNumber: r.purchase_number || '',
          supplierName: r.supplier_name || '',
          itemCount: items.length,
          items,
          total: r.total || 0,
          notes: r.notes || '',
          createdAt: r.created_at,
        };
      });
      const bySupplier = {};
      for (const r of rows) {
        const key = r.supplierName || 'Unknown';
        if (!bySupplier[key]) bySupplier[key] = { supplierName: key, count: 0, total: 0 };
        bySupplier[key].count += 1;
        bySupplier[key].total += r.total;
      }
      res.json({
        from,
        to,
        rows,
        bySupplier: Object.values(bySupplier),
        totals: { count: rows.length, total: rows.reduce((s, r) => s + r.total, 0) },
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/sale-returns', attachUser, requirePage('analytics'), (req, res) => {
    try {
      const from = req.query.from || null;
      const to = req.query.to || null;
      let rowsDb = db.prepare('SELECT * FROM returns ORDER BY created_at DESC').all();
      if (from) rowsDb = rowsDb.filter((r) => String(r.created_at).slice(0, 10) >= from);
      if (to) rowsDb = rowsDb.filter((r) => String(r.created_at).slice(0, 10) <= to);
      const rows = rowsDb.map((r) => {
        const items = JSON.parse(r.items || '[]');
        return {
          id: r.id,
          returnNumber: r.return_number,
          invoiceNumber: r.invoice_number || '',
          customerName: r.customer_name || '',
          itemCount: items.length,
          items,
          total: r.total || 0,
          notes: r.notes || '',
          createdAt: r.created_at,
        };
      });
      res.json({
        from,
        to,
        rows,
        totals: {
          count: rows.length,
          total: rows.reduce((s, r) => s + r.total, 0),
          qty: rows.reduce(
            (s, r) => s + r.items.reduce((q, i) => q + (Number(i.quantity) || 0), 0),
            0
          ),
        },
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/sale-purchase', attachUser, requirePage('analytics'), (req, res) => {
    try {
      const from = req.query.from || null;
      const to = req.query.to || null;
      const inRange = (at) => {
        const day = String(at).slice(0, 10);
        if (from && day < from) return false;
        if (to && day > to) return false;
        return true;
      };
      const invoices = db.prepare('SELECT * FROM invoices').all().filter((i) => inRange(i.created_at));
      const saleReturns = db.prepare('SELECT * FROM returns').all().filter((r) => inRange(r.created_at));
      const purchases = db.prepare('SELECT * FROM purchases').all().filter((p) => inRange(p.created_at));
      const purchaseReturns = db
        .prepare('SELECT * FROM purchase_returns')
        .all()
        .filter((r) => inRange(r.created_at));

      const salesTotal = invoices.reduce((s, i) => s + (i.total || 0), 0);
      const saleReturnsTotal = saleReturns.reduce((s, r) => s + (r.total || 0), 0);
      const purchasesTotal = purchases.reduce((s, p) => s + (p.total || 0), 0);
      const purchaseReturnsTotal = purchaseReturns.reduce((s, r) => s + (r.total || 0), 0);

      const byDay = {};
      const bump = (day, key, amount) => {
        if (!byDay[day]) {
          byDay[day] = { day, sales: 0, saleReturns: 0, purchases: 0, purchaseReturns: 0 };
        }
        byDay[day][key] += amount;
      };
      for (const i of invoices) bump(String(i.created_at).slice(0, 10), 'sales', i.total || 0);
      for (const r of saleReturns) bump(String(r.created_at).slice(0, 10), 'saleReturns', r.total || 0);
      for (const p of purchases) bump(String(p.created_at).slice(0, 10), 'purchases', p.total || 0);
      for (const r of purchaseReturns) {
        bump(String(r.created_at).slice(0, 10), 'purchaseReturns', r.total || 0);
      }

      const days = Object.values(byDay)
        .map((d) => ({
          ...d,
          netSales: d.sales - d.saleReturns,
          netPurchases: d.purchases - d.purchaseReturns,
        }))
        .sort((a, b) => a.day.localeCompare(b.day));

      res.json({
        from,
        to,
        summary: {
          salesTotal,
          saleReturnsTotal,
          netSales: salesTotal - saleReturnsTotal,
          salesCount: invoices.length,
          saleReturnsCount: saleReturns.length,
          purchasesTotal,
          purchaseReturnsTotal,
          netPurchases: purchasesTotal - purchaseReturnsTotal,
          purchasesCount: purchases.length,
          purchaseReturnsCount: purchaseReturns.length,
        },
        days,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/profit-loss', attachUser, requirePage('profitLoss'), (req, res) => {
    try {
      const showProfit = canPerformAction(req.perms, 'view.profit');
      const from = req.query.from || null;
      const to = req.query.to || null;
      const inRange = (at) => {
        const day = String(at).slice(0, 10);
        if (from && day < from) return false;
        if (to && day > to) return false;
        return true;
      };
      const invoices = db.prepare('SELECT * FROM invoices').all().filter((i) => inRange(i.created_at));
      const saleReturns = db.prepare('SELECT * FROM returns').all().filter((r) => inRange(r.created_at));
      const purchases = db.prepare('SELECT * FROM purchases').all().filter((p) => inRange(p.created_at));
      const expenses = db.prepare('SELECT * FROM expenses').all().filter((e) => {
        const day = String(e.expense_date || e.created_at).slice(0, 10);
        if (from && day < from) return false;
        if (to && day > to) return false;
        return true;
      });

      const grossSales = invoices.reduce((s, i) => s + (i.total || 0), 0);
      const saleReturnsTotal = saleReturns.reduce((s, r) => s + (r.total || 0), 0);
      const netSales = grossSales - saleReturnsTotal;
      const grossProfit = invoices.reduce((s, i) => s + (i.profit || 0), 0);
      const profitReversed = saleReturns.reduce((s, r) => s + (r.profit_reversed || 0), 0);
      const netProfit = grossProfit - profitReversed;
      const expensesTotal = expenses.reduce((s, e) => s + (e.amount || 0), 0);
      const purchasesTotal = purchases.reduce((s, p) => s + (p.total || 0), 0);

      const byCategory = {};
      for (const e of expenses) {
        const key = e.category || 'Other';
        byCategory[key] = (byCategory[key] || 0) + (e.amount || 0);
      }

      res.json({
        from,
        to,
        showProfit,
        summary: {
          grossSales,
          saleReturnsTotal,
          netSales,
          grossProfit: showProfit ? grossProfit : null,
          netProfit: showProfit ? netProfit : null,
          expensesTotal,
          purchasesTotal,
          netAfterExpenses: showProfit ? netProfit - expensesTotal : null,
          invoiceCount: invoices.length,
          returnCount: saleReturns.length,
          expenseCount: expenses.length,
        },
        expensesByCategory: Object.entries(byCategory)
          .map(([category, total]) => ({ category, total }))
          .sort((a, b) => b.total - a.total),
        expenseRows: expenses.map((e) => ({
          id: e.id,
          date: e.expense_date || e.created_at,
          category: e.category || '',
          description: e.description || '',
          amount: e.amount || 0,
          method: e.method || '',
        })),
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/audit', attachUser, requirePage('auditReport'), (req, res) => {
    try {
      if (req.user?.role !== 'admin' && !canPerformAction(req.perms, 'view.profit')) {
        // page gate already applied; keep open for custom roles with page access
      }
      const from = req.query.from || null;
      const to = req.query.to || null;
      const entity = req.query.entity || null;
      const action = req.query.action || null;
      const userId = req.query.userId || null;
      const q = String(req.query.q || '')
        .trim()
        .toLowerCase();
      const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 200));

      let sql = 'SELECT * FROM audit_log WHERE 1=1';
      const params = [];
      if (from) {
        sql += ' AND substr(created_at, 1, 10) >= ?';
        params.push(from);
      }
      if (to) {
        sql += ' AND substr(created_at, 1, 10) <= ?';
        params.push(to);
      }
      if (entity) {
        sql += ' AND entity = ?';
        params.push(entity);
      }
      if (action) {
        sql += ' AND action = ?';
        params.push(action);
      }
      if (userId) {
        sql += ' AND user_id = ?';
        params.push(userId);
      }
      sql += ' ORDER BY created_at DESC LIMIT ?';
      params.push(limit);

      let rows = db.prepare(sql).all(...params);
      if (q) {
        rows = rows.filter(
          (r) =>
            String(r.summary || '')
              .toLowerCase()
              .includes(q) ||
            String(r.user_name || '')
              .toLowerCase()
              .includes(q) ||
            String(r.entity_id || '')
              .toLowerCase()
              .includes(q)
        );
      }

      res.json({
        from,
        to,
        rows: rows.map((r) => ({
          id: r.id,
          createdAt: r.created_at,
          userId: r.user_id,
          userName: r.user_name || '',
          action: r.action,
          entity: r.entity,
          entityId: r.entity_id,
          summary: r.summary,
          meta: r.meta ? JSON.parse(r.meta) : null,
        })),
        count: rows.length,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/item-profit', attachUser, requirePage('itemProfit'), (req, res) => {
    try {
      if (!canPerformAction(req.perms, 'view.profit') && req.user?.role !== 'admin') {
        // still allow page but hide profit numbers if no permission — admin always ok via canPerformAction for admin
      }
      const showProfit = canPerformAction(req.perms, 'view.profit');
      const from = req.query.from || null;
      const to = req.query.to || null;
      let invoices = db.prepare('SELECT * FROM invoices').all();
      if (from) invoices = invoices.filter((i) => String(i.created_at).slice(0, 10) >= from);
      if (to) invoices = invoices.filter((i) => String(i.created_at).slice(0, 10) <= to);

      const map = new Map();
      for (const inv of invoices) {
        const items = JSON.parse(inv.items || '[]');
        for (const item of items) {
          const key = item.productId || item.productName;
          if (!map.has(key)) {
            map.set(key, {
              productId: item.productId,
              productName: item.productName,
              category: '',
              qtySold: 0,
              revenue: 0,
              cost: 0,
              profit: 0,
            });
          }
          const row = map.get(key);
          const qty = Number(item.quantity) || 0;
          const revenue = Number(item.total) || 0;
          const cost = (Number(item.costPrice) || 0) * qty;
          row.qtySold += qty;
          row.revenue += revenue;
          row.cost += cost;
          row.profit += revenue - cost;
        }
      }

      const products = db.prepare('SELECT id, category FROM products').all();
      const catById = Object.fromEntries(products.map((p) => [p.id, p.category || '']));
      let rows = [...map.values()].map((r) => ({
        ...r,
        category: catById[r.productId] || '',
        profit: showProfit ? r.profit : undefined,
        cost: showProfit || canPerformAction(req.perms, 'view.costPrice') ? r.cost : undefined,
      }));
      rows.sort((a, b) => (b.revenue || 0) - (a.revenue || 0));

      const byCategory = {};
      for (const r of rows) {
        const cat = r.category || 'Uncategorized';
        if (!byCategory[cat]) byCategory[cat] = { category: cat, qtySold: 0, revenue: 0, profit: 0 };
        byCategory[cat].qtySold += r.qtySold;
        byCategory[cat].revenue += r.revenue;
        if (showProfit) byCategory[cat].profit += r.profit || 0;
      }

      res.json({
        from,
        to,
        rows,
        byCategory: Object.values(byCategory).sort((a, b) => b.revenue - a.revenue),
        showProfit,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/analytics-summary', attachUser, requirePage('analytics'), (req, res) => {
    try {
      const from = String(req.query.from || '').trim() || null;
      const to = String(req.query.to || '').trim() || null;
      const prevFrom = String(req.query.prevFrom || '').trim() || null;
      const prevTo = String(req.query.prevTo || '').trim() || null;
      const showProfit =
        canPerformAction(req.perms, 'view.profit') || req.user?.role === 'admin';

      const loadInvoices = (f, t) => {
        const where = [];
        const params = [];
        if (f) {
          where.push(`date(created_at) >= date(?)`);
          params.push(f);
        }
        if (t) {
          where.push(`date(created_at) <= date(?)`);
          params.push(t);
        }
        const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
        return db
          .prepare(`SELECT * FROM invoices ${whereSql} ORDER BY created_at DESC`)
          .all(...params);
      };

      const loadReturns = (f, t) => {
        const where = [];
        const params = [];
        if (f) {
          where.push(`date(created_at) >= date(?)`);
          params.push(f);
        }
        if (t) {
          where.push(`date(created_at) <= date(?)`);
          params.push(t);
        }
        const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
        return db
          .prepare(`SELECT * FROM returns ${whereSql} ORDER BY created_at DESC`)
          .all(...params);
      };

      const parseItems = (row) => {
        try {
          return JSON.parse(row.items || '[]');
        } catch {
          return [];
        }
      };

      const summarize = (invoiceRows, returnRows) => {
        let grossRevenue = 0;
        let invoiceProfit = 0;
        let itemsSold = 0;
        for (const inv of invoiceRows) {
          grossRevenue += Number(inv.total) || 0;
          invoiceProfit += Number(inv.profit) || 0;
          for (const item of parseItems(inv)) {
            itemsSold += Number(item.quantity) || 0;
          }
        }
        let totalRefunds = 0;
        let profitReversed = 0;
        let itemsReturned = 0;
        for (const ret of returnRows) {
          totalRefunds += Number(ret.total) || 0;
          profitReversed += Number(ret.profit_reversed) || 0;
          for (const item of parseItems(ret)) {
            itemsReturned += Number(item.quantity) || 0;
          }
        }
        const totalRevenue = grossRevenue - totalRefunds;
        const totalProfit = invoiceProfit - profitReversed;
        const totalTransactions = invoiceRows.length;
        const totalReturns = returnRows.length;
        return {
          grossRevenue,
          totalRevenue,
          totalProfit: showProfit ? totalProfit : 0,
          totalRefunds,
          itemsSold,
          itemsReturned,
          totalTransactions,
          totalReturns,
          avgTransactionValue: totalTransactions > 0 ? totalRevenue / totalTransactions : 0,
          profitMargin: totalRevenue > 0 && showProfit ? (totalProfit / totalRevenue) * 100 : 0,
        };
      };

      const invoices = loadInvoices(from, to);
      const returns = loadReturns(from, to);
      const metrics = summarize(invoices, returns);

      let revenueChange = 0;
      if (prevFrom || prevTo) {
        const prevInv = loadInvoices(prevFrom, prevTo);
        const prevRet = loadReturns(prevFrom, prevTo);
        const prev = summarize(prevInv, prevRet);
        revenueChange =
          prev.totalRevenue > 0
            ? ((metrics.totalRevenue - prev.totalRevenue) / prev.totalRevenue) * 100
            : 0;
      }

      const trendMap = {};
      for (const inv of invoices) {
        const key = String(inv.created_at || '').slice(0, 10);
        if (!key) continue;
        if (!trendMap[key]) {
          trendMap[key] = { key, revenue: 0, profit: 0, transactions: 0, returns: 0 };
        }
        trendMap[key].revenue += Number(inv.total) || 0;
        trendMap[key].profit += showProfit ? Number(inv.profit) || 0 : 0;
        trendMap[key].transactions += 1;
      }
      for (const ret of returns) {
        const key = String(ret.created_at || '').slice(0, 10);
        if (!key) continue;
        if (!trendMap[key]) {
          trendMap[key] = { key, revenue: 0, profit: 0, transactions: 0, returns: 0 };
        }
        trendMap[key].revenue -= Number(ret.total) || 0;
        trendMap[key].profit -= showProfit ? Number(ret.profit_reversed) || 0 : 0;
        trendMap[key].returns += 1;
      }
      const trend = Object.values(trendMap).sort((a, b) => a.key.localeCompare(b.key));

      const productSales = {};
      for (const inv of invoices) {
        for (const item of parseItems(inv)) {
          const id = item.productId || item.productName;
          if (!productSales[id]) {
            productSales[id] = {
              productId: item.productId,
              name: item.productName,
              quantity: 0,
              revenue: 0,
            };
          }
          productSales[id].quantity += Number(item.quantity) || 0;
          productSales[id].revenue += Number(item.total) || 0;
        }
      }
      for (const ret of returns) {
        for (const item of parseItems(ret)) {
          const id = item.productId || item.productName;
          if (!productSales[id]) continue;
          productSales[id].quantity -= Number(item.quantity) || 0;
          productSales[id].revenue -= Number(item.total) || 0;
        }
      }
      const topProducts = Object.values(productSales)
        .filter((p) => p.quantity > 0)
        .sort((a, b) => b.quantity - a.quantity)
        .slice(0, 15);

      const defaultReorder = getDefaultReorderLevel(db);
      const lowStock = db
        .prepare(
          `SELECT id, name, sku, stock, reorder_level AS reorderLevel
           FROM products
           ORDER BY stock ASC, name ASC`
        )
        .all()
        .filter(
          (p) =>
            (Number(p.stock) || 0) <= 0 ||
            isProductLowStock(p.stock, p.reorderLevel, defaultReorder)
        )
        .slice(0, 20);

      const bills = invoices.slice(0, 150).map((inv) => {
        const items = parseItems(inv);
        return {
          id: inv.id,
          invoiceNumber: inv.invoice_number,
          createdAt: inv.created_at,
          customerName: inv.customer_name,
          salesman: inv.salesman || undefined,
          total: Number(inv.total) || 0,
          itemCount: items.length,
          items: items.map((it) => ({
            productId: it.productId,
            productName: it.productName,
            quantity: it.quantity,
            total: it.total,
          })),
        };
      });

      res.json({
        from,
        to,
        showProfit,
        metrics: { ...metrics, revenueChange },
        trend,
        topProducts,
        lowStock,
        bills,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/reports/aging', attachUser, requirePage('agingReport'), (req, res) => {
    try {
      // Reuse credit balance logic lightly
      const customers = db.prepare('SELECT * FROM customers').all();
      const invoices = db.prepare('SELECT * FROM invoices').all();
      const payments = db.prepare('SELECT * FROM credit_payments').all();
      const returns = db.prepare('SELECT * FROM returns').all();
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const rows = [];
      for (const c of customers) {
        const custInvoices = invoices.filter((i) => i.customer_id === c.id);
        let creditSales = 0;
        let oldestCreditAt = null;
        for (const inv of custInvoices) {
          const credit =
            Number(inv.credit_amount) ||
            (inv.payment_method === 'credit' ? Number(inv.total) || 0 : 0);
          if (credit > 0) {
            creditSales += credit;
            if (!oldestCreditAt || inv.created_at < oldestCreditAt) oldestCreditAt = inv.created_at;
          }
        }
        const custReturns = returns.filter((r) => r.customer_id === c.id);
        const creditReturns = custReturns.reduce((s, r) => s + (r.total || 0), 0);
        const paid = payments
          .filter((p) => p.customer_id === c.id)
          .reduce((s, p) => s + (p.amount || 0), 0);
        const balance = Math.max(0, creditSales - creditReturns - paid);
        if (balance <= 0) continue;

        let days = 0;
        if (oldestCreditAt) {
          const d = new Date(oldestCreditAt);
          d.setHours(0, 0, 0, 0);
          days = Math.max(0, Math.floor((today - d) / (24 * 60 * 60 * 1000)));
        }
        let bucket = '0-30';
        if (days > 90) bucket = '90+';
        else if (days > 60) bucket = '61-90';
        else if (days > 30) bucket = '31-60';

        rows.push({
          customerId: c.id,
          customerName: c.name,
          phone: c.phone || '',
          balance,
          daysOutstanding: days,
          bucket,
          oldestCreditAt,
        });
      }
      rows.sort((a, b) => b.balance - a.balance);
      const buckets = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 };
      for (const r of rows) buckets[r.bucket] += r.balance;
      res.json({
        rows,
        buckets,
        totalBalance: rows.reduce((s, r) => s + r.balance, 0),
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // silence unused
  void requireAdmin;
  void toDateKeyInTz;
}
