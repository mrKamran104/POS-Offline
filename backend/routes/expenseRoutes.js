/**
 * Shop expense register.
 */
import { v4 as uuidv4 } from 'uuid';
import { expenseAuditMeta } from '../auditMeta.js';
import { collectChanges, withChangesMeta, changesSummarySuffix } from '../auditDiff.js';
import { shopTodayKey, resolveReportTz, inShopDateRange } from '../utils/dateKey.js';

export function registerExpenseRoutes(app, {
  attachUser,
  requirePage,
  requireAction,
  commercialRepository,
  writeAudit,
  getShopTimezone,
  isBusinessDateClosed,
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

  function reportTz(req) {
    return resolveReportTz(req.query?.tz, getShopTimezone());
  }

  function inRangeAt(at, from, to, tz) {
    return inShopDateRange(at, from, to, tz);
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

  // ---------- Expenses ----------
  const EXPENSE_METHODS = new Set(['cash', 'card', 'bank']);
  const EXPENSE_CATEGORIES = new Set([
    'rent',
    'utilities',
    'salary',
    'transport',
    'misc',
    'other',
  ]);

  function normalizeExpenseMethod(raw) {
    const m = String(raw || 'cash')
      .trim()
      .toLowerCase();
    return EXPENSE_METHODS.has(m) ? m : 'cash';
  }

  function normalizeExpenseCategory(raw) {
    const c = String(raw || 'misc')
      .trim()
      .toLowerCase();
    return EXPENSE_CATEGORIES.has(c) ? c : 'misc';
  }

  function roundMoney2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  app.get('/api/expenses', attachUser, requirePage('expenses'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Expenses service unavailable' });
      }
      const from = String(req.query.from || '').trim() || null;
      const to = String(req.query.to || '').trim() || null;
      const category = String(req.query.category || '').trim().toLowerCase() || null;
      const method = String(req.query.method || '').trim().toLowerCase() || null;
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';

      const allRows = await commercialRepository.listExpenses({
        from,
        to,
        category,
        method,
      });
      const mappedAll = allRows.map(mapExpense);
      const byMethod = { cash: 0, card: 0, bank: 0, other: 0 };
      const byCategory = {};
      let totalAmt = 0;
      for (const r of mappedAll) {
        const amt = Number(r.amount) || 0;
        totalAmt += amt;
        const m = String(r.method || 'cash').toLowerCase();
        if (m === 'cash' || m === 'card' || m === 'bank') byMethod[m] += amt;
        else byMethod.other += amt;
        const cat = r.category || 'misc';
        byCategory[cat] = (byCategory[cat] || 0) + amt;
      }
      const totals = {
        count: mappedAll.length,
        total: roundMoney2(totalAmt),
        cashTotal: roundMoney2(byMethod.cash),
        cardTotal: roundMoney2(byMethod.card),
        bankTotal: roundMoney2(byMethod.bank),
        byMethod,
        byCategory: Object.entries(byCategory)
          .map(([category, amount]) => ({ category, amount: roundMoney2(amount) }))
          .sort((a, b) => b.amount - a.amount),
      };

      if (!paged) {
        return res.json({ from, to, rows: mappedAll, totals });
      }

      const pageLimit = limit || 50;
      const pageRows = mappedAll.slice(offset, offset + pageLimit);
      res.json({
        from,
        to,
        rows: pageRows,
        total: mappedAll.length,
        limit: pageLimit,
        offset,
        totals,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/expenses', attachUser, requireAction('expenses.create'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Expenses service unavailable' });
      }
      const { category, description, amount, method, expenseDate, notes } = req.body;
      const amt = roundMoney2(amount);
      if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be greater than 0' });
      const id = uuidv4();
      const expenseNumber = await commercialRepository.nextExpenseNumber('EXP');
      const date =
        typeof expenseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expenseDate)
          ? expenseDate
          : shopTodayKey(getShopTimezone());
      const dayCloseError = await blockIfDateClosed(date, req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });
      const cat = normalizeExpenseCategory(category);
      const payMethod = normalizeExpenseMethod(method);
      const created = await commercialRepository.createExpense({
        id,
        expense_number: expenseNumber,
        category: cat,
        description: String(description || '').trim(),
        amount: amt,
        method: payMethod,
        expense_date: date,
        notes: notes != null && String(notes).trim() ? String(notes).trim() : null,
      });
      await writeAudit(req, {
        action: 'create',
        entity: 'expense',
        entityId: id,
        summary: `Expense ${expenseNumber}: ${cat} ${amt}`,
        meta: expenseAuditMeta(created),
      });
      res.status(201).json(mapExpense(created));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/expenses/:id', attachUser, requireAction('expenses.create'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Expenses service unavailable' });
      }
      const existing = await commercialRepository.getExpense(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Expense not found' });
      const existingDateCloseError = await blockIfDateClosed(existing.expense_date, req);
      if (existingDateCloseError) return res.status(400).json({ error: existingDateCloseError });
      const { category, description, amount, method, expenseDate, notes } = req.body;
      const amt = roundMoney2(amount != null ? amount : existing.amount);
      if (!(amt > 0)) return res.status(400).json({ error: 'Amount must be greater than 0' });
      const date =
        typeof expenseDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(expenseDate)
          ? expenseDate
          : existing.expense_date;
      const newDateCloseError = await blockIfDateClosed(date, req);
      if (newDateCloseError) return res.status(400).json({ error: newDateCloseError });
      const cat =
        category != null ? normalizeExpenseCategory(category) : existing.category || 'misc';
      const payMethod =
        method != null ? normalizeExpenseMethod(method) : normalizeExpenseMethod(existing.method);
      const desc =
        description != null ? String(description).trim() : existing.description || '';
      const noteVal =
        notes !== undefined
          ? notes != null && String(notes).trim()
            ? String(notes).trim()
            : null
          : existing.notes;
      const updated = await commercialRepository.updateExpense(req.params.id, {
        category: cat,
        description: desc,
        amount: amt,
        method: payMethod,
        expense_date: date,
        notes: noteVal,
      });
      const expenseChanges = collectChanges(
        {
          category: existing.category,
          description: existing.description,
          amount: existing.amount,
          method: existing.method,
          expenseDate: existing.expense_date,
          notes: existing.notes,
        },
        {
          category: cat,
          description: desc,
          amount: amt,
          method: payMethod,
          expenseDate: date,
          notes: noteVal,
        }
      );
      await writeAudit(req, {
        action: 'update',
        entity: 'expense',
        entityId: req.params.id,
        summary: `Updated expense ${existing.expense_number}${changesSummarySuffix(expenseChanges)}`,
        meta: withChangesMeta(undefined, expenseChanges),
      });
      res.json(mapExpense(updated));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/expenses/:id', attachUser, requireAction('expenses.delete'), async (req, res) => {
    try {
      if (!commercialRepository) {
        return res.status(500).json({ error: 'Expenses service unavailable' });
      }
      const row = await commercialRepository.getExpense(req.params.id);
      if (!row) return res.status(404).json({ error: 'Expense not found' });
      const dayCloseError = await blockIfDateClosed(row.expense_date, req);
      if (dayCloseError) return res.status(400).json({ error: dayCloseError });
      await commercialRepository.deleteExpense(req.params.id);
      await writeAudit(req, {
        action: 'delete',
        entity: 'expense',
        entityId: req.params.id,
        summary: `Deleted expense ${row.expense_number}`,
        meta: expenseAuditMeta(row),
      });
      res.json({ message: 'Expense deleted', expenseDate: row.expense_date });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

}
