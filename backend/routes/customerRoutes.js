/**
 * Customer master data.
 */
import { v4 as uuidv4 } from 'uuid';
import {
  canReadCustomers,
} from '../permissions.js';
import { partyAuditMeta } from '../auditMeta.js';
import { collectChanges, withChangesMeta, changesSummarySuffix } from '../auditDiff.js';

export function registerCustomerRoutes(app, {
  attachUser,
  requireAction,
  customersRepository,
  customerCredit,
  writeAudit,
}) {
  // ===================== CUSTOMER ROUTES =====================

  function mapCustomerRow(c, extra = {}) {
    return {
      id: c.id,
      name: c.name,
      email: c.email || undefined,
      phone: c.phone || '',
      address: c.address || undefined,
      notes: c.notes || undefined,
      openingBalance: Number(c.opening_balance) || 0,
      creditLimit: Number(c.credit_limit) || 0,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
      ...extra,
    };
  }

  // Get customers — optional q / limit / offset (paged includes invoice stats)
  app.get('/api/customers', attachUser, async (req, res) => {
    try {
      if (!canReadCustomers(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }

      const q = String(req.query.q || '').trim();
      const limitRaw = parseInt(String(req.query.limit || ''), 10);
      const offsetRaw = parseInt(String(req.query.offset || ''), 10);
      const limit = Number.isFinite(limitRaw) ? Math.min(5000, Math.max(1, limitRaw)) : 0;
      const offset = Number.isFinite(offsetRaw) ? Math.max(0, offsetRaw) : 0;
      const paged = limit > 0 || String(req.query.paged || '') === '1';
      const withStats = paged || String(req.query.stats || '') === '1';
      const STATS_CAP = 500;
      const idList = String(req.query.ids || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, STATS_CAP);

      async function mapCustomersBatched(customers, includeStats) {
        const ids = customers.map((c) => c.id);
        const [statsMap, lockedSet] = await Promise.all([
          includeStats
            ? customersRepository.invoiceStatsForIds(ids)
            : Promise.resolve(new Map()),
          customersRepository.ledgerActivityIds(ids),
        ]);
        return customers.map((c) => {
          const st = statsMap.get(c.id) || { bills: 0, spent: 0 };
          return mapCustomerRow(c, {
            openingLocked: lockedSet.has(c.id),
            ...(includeStats
              ? { bills: st.bills, spent: st.spent, lastAt: st.lastAt }
              : {}),
          });
        });
      }

      if (idList.length) {
        const customers = await customersRepository.listByIds(idList);
        const items = await mapCustomersBatched(customers, true);
        return res.json({
          items,
          total: items.length,
          limit: idList.length,
          offset: 0,
        });
      }

      if (!paged) {
        // Default-capped even in the "unpaged" shape, so a caller that forgets to pass
        // limit/paged can't pull the entire customer table on every load.
        const customers = await customersRepository.list({ q });
        return res.json(customers.map(mapCustomerRow));
      }

      const pageLimit = Math.min(STATS_CAP, limit || 100);
      const [total, customers] = await Promise.all([
        customersRepository.count({ q }),
        customersRepository.list({ q, limit: pageLimit, offset }),
      ]);

      const items = await mapCustomersBatched(customers, withStats);

      let summary = { total, withSales: 0, totalSpent: 0 };
      if (withStats) {
        summary = await customersRepository.summaryWithSales({ q });
        if (!summary.total) summary.total = total;
      }

      res.json({
        items,
        total,
        limit: pageLimit,
        offset,
        summary,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get('/api/customers/:id', attachUser, async (req, res) => {
    try {
      if (!canReadCustomers(req.perms)) {
        return res.status(403).json({ error: 'Access denied' });
      }
      const row = await customersRepository.getById(req.params.id);
      if (!row) return res.status(404).json({ error: 'Customer not found' });
      res.json(
        mapCustomerRow(row, {
          openingLocked: await customerCredit.customerHasLedgerActivity(row.id),
          due: await customerCredit.customerCreditBalance(row.id),
        })
      );
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Create customer
  app.post('/api/customers', attachUser, requireAction('customers.create'), async (req, res) => {
    try {
      const name = String(req.body.name || '').trim();
      const phone = String(req.body.phone || '').trim();
      if (!name || !phone) {
        return res.status(400).json({ error: 'Customer name and phone are required' });
      }
      const email = req.body.email?.trim() || null;
      const address = req.body.address?.trim() || null;
      const notes = req.body.notes?.trim() || null;
      const opening = Math.max(0, Number(req.body.openingBalance) || 0);
      const creditLimit = Math.max(0, Number(req.body.creditLimit) || 0);
      if (opening > 0 && req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Only admin can set customer opening balance' });
      }

      if (await customersRepository.phoneTaken(phone)) {
        return res.status(400).json({ error: 'A customer with this phone already exists' });
      }
      // Note: intentionally no duplicate-name block — many unrelated pharmacy customers
      // legitimately share common names. Phone number is the real uniqueness check above.

      const id = uuidv4();
      const customer = await customersRepository.create({
        id,
        name,
        email,
        phone,
        address,
        notes,
        opening_balance: opening,
        credit_limit: creditLimit,
      });
      await writeAudit(req, {
        action: 'create',
        entity: 'customer',
        entityId: id,
        summary: `Created customer ${name}`,
        meta: partyAuditMeta(customer, 'customer'),
      });

      res.status(201).json(mapCustomerRow(customer));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Update customer
  app.put('/api/customers/:id', attachUser, requireAction('customers.edit'), async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await customersRepository.getById(id);
      if (!existing) return res.status(404).json({ error: 'Customer not found' });

      const name =
        req.body.name !== undefined ? String(req.body.name || '').trim() : String(existing.name || '').trim();
      const phone =
        req.body.phone !== undefined
          ? String(req.body.phone || '').trim()
          : String(existing.phone || '').trim();
      if (!name || !phone) {
        return res.status(400).json({ error: 'Customer name and phone are required' });
      }

      if (await customersRepository.phoneTaken(phone, id)) {
        return res.status(400).json({ error: 'A customer with this phone already exists' });
      }
      // Note: intentionally no duplicate-name block — see POST /api/customers above.

      const email =
        req.body.email !== undefined ? req.body.email?.trim() || null : existing.email;
      const address =
        req.body.address !== undefined ? req.body.address?.trim() || null : existing.address;
      const notes =
        req.body.notes !== undefined ? req.body.notes?.trim() || null : existing.notes;
      const prevOpening = Number(existing.opening_balance) || 0;
      let opening = prevOpening;
      if (req.body.openingBalance !== undefined) {
        const nextOpening = Math.max(0, Number(req.body.openingBalance) || 0);
        if (Math.abs(nextOpening - prevOpening) > 0.001 && req.user?.role !== 'admin') {
          return res.status(403).json({ error: 'Only admin can change customer opening balance' });
        }
        if (
          Math.abs(nextOpening - prevOpening) > 0.001 &&
          (await customerCredit.customerHasLedgerActivity(id))
        ) {
          return res.status(400).json({
            error:
              'Opening balance is locked after invoices, returns, payments, or quotations. Use credit collect / sale return instead.',
          });
        }
        opening = nextOpening;
      }

      const creditLimit =
        req.body.creditLimit !== undefined
          ? Math.max(0, Number(req.body.creditLimit) || 0)
          : Number(existing.credit_limit) || 0;

      const customer = await customersRepository.update(id, {
        name,
        email,
        phone,
        address,
        notes,
        opening_balance: opening,
        credit_limit: creditLimit,
      });
      if (name !== existing.name) {
        await customersRepository.syncRelatedCustomerNames(id, name);
      }

      const customerChanges = collectChanges(
        {
          name: existing.name,
          phone: existing.phone,
          email: existing.email,
          address: existing.address,
          notes: existing.notes,
          openingBalance: existing.opening_balance,
          creditLimit: existing.credit_limit,
        },
        {
          name,
          phone,
          email,
          address,
          notes,
          openingBalance: opening,
          creditLimit,
        }
      );
      await writeAudit(req, {
        action: 'update',
        entity: 'customer',
        entityId: id,
        summary: `Updated customer ${name}${changesSummarySuffix(customerChanges)}`,
        meta: withChangesMeta(undefined, customerChanges),
      });
      res.json(mapCustomerRow(customer));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // Delete customer
  app.delete('/api/customers/:id', attachUser, requireAction('customers.delete'), async (req, res) => {
    try {
      const existing = await customersRepository.getById(req.params.id);
      if (!existing) return res.status(404).json({ error: 'Customer not found' });

      const {
        invoiceCount,
        returnCount,
        paymentCount,
        quotationCount,
        heldCount,
      } = await customersRepository.deleteBlockers(req.params.id);
      const due = await customerCredit.customerCreditBalance(req.params.id);
      if (
        invoiceCount > 0 ||
        returnCount > 0 ||
        paymentCount > 0 ||
        quotationCount > 0 ||
        heldCount > 0 ||
        Math.abs(due) > 0.001
      ) {
        return res.status(400).json({
          error: `Cannot delete customer with history (invoices ${invoiceCount}, returns ${returnCount}, payments ${paymentCount}, quotations ${quotationCount}, held bills ${heldCount}, due ${due}). Clear credit first or keep the master for records.`,
        });
      }

      await customersRepository.delete(req.params.id);
      await writeAudit(req, {
        action: 'delete',
        entity: 'customer',
        entityId: req.params.id,
        summary: `Deleted customer ${existing.name}`,
        meta: partyAuditMeta(existing, 'customer'),
      });
      res.json({ message: 'Customer deleted successfully' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

}
