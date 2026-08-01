/**
 * POS held / parked bills.
 */
import { v4 as uuidv4 } from 'uuid';

export function registerHeldBillRoutes(app, {
  attachUser,
  requirePage,
  heldBillsRepository,
}) {
  function mapHeldBill(row) {
    let items = [];
    let discountInput = null;
    let discountMode = null;
    try {
      const parsed = JSON.parse(row.items || '[]');
      if (Array.isArray(parsed)) {
        items = parsed;
      } else if (parsed && Array.isArray(parsed.lines)) {
        items = parsed.lines;
        if (parsed.discountInput != null && Number.isFinite(Number(parsed.discountInput))) {
          discountInput = Number(parsed.discountInput);
        }
        if (parsed.discountMode === 'percent' || parsed.discountMode === 'amount') {
          discountMode = parsed.discountMode;
        }
      }
    } catch {
      items = [];
    }
    return {
      id: row.id,
      label: row.label || undefined,
      customerId: row.customer_id || 'walk-in',
      customerName: row.customer_name || 'Walk-in Customer',
      items,
      discount: Number(row.discount) || 0,
      discountInput: discountInput == null ? undefined : discountInput,
      discountMode: discountMode || undefined,
      priceMode: row.price_mode === 'wholesale' ? 'wholesale' : 'retail',
      subtotal: Number(row.subtotal) || 0,
      salesman: row.salesman || undefined,
      heldAt: row.held_at,
    };
  }

  app.get('/api/held-bills', attachUser, requirePage('pos'), async (req, res) => {
    try {
      const isAdminUser = req.user?.role === 'admin';
      const rows = await heldBillsRepository.listForUser({
        userId: req.user.id,
        isAdmin: isAdminUser,
      });
      res.json(rows.map(mapHeldBill));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post('/api/held-bills', attachUser, requirePage('pos'), async (req, res) => {
    try {
      const {
        customerId,
        customerName,
        items,
        discount,
        discountInput,
        discountMode: bodyDiscountMode,
        priceMode,
        subtotal,
        label,
        salesman,
      } = req.body;

      if (!Array.isArray(items) || items.length === 0) {
        return res.status(400).json({ error: 'Held bill requires at least one item' });
      }

      const id = uuidv4();
      const heldAt = new Date().toISOString();
      const mode = priceMode === 'wholesale' ? 'wholesale' : 'retail';
      const inputMode = bodyDiscountMode === 'percent' ? 'percent' : bodyDiscountMode === 'amount' ? 'amount' : null;
      const inputNum =
        discountInput != null && Number.isFinite(Number(discountInput))
          ? Math.max(0, Number(discountInput))
          : null;
      const itemsPayload = JSON.stringify({
        v: 2,
        lines: items,
        ...(inputNum != null ? { discountInput: inputNum } : {}),
        ...(inputMode ? { discountMode: inputMode } : {}),
      });

      await heldBillsRepository.create({
        id,
        label: typeof label === 'string' && label.trim() ? label.trim() : null,
        customer_id: customerId && customerId !== 'walk-in' ? customerId : null,
        customer_name: customerName || 'Walk-in Customer',
        items: itemsPayload,
        discount: Math.max(0, Number(discount) || 0),
        price_mode: mode,
        subtotal: Math.max(0, Number(subtotal) || 0),
        salesman: typeof salesman === 'string' ? salesman.trim() : '',
        held_at: heldAt,
        created_by: req.user?.id || null,
      });

      const row = await heldBillsRepository.getById(id);
      res.status(201).json(mapHeldBill(row));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.patch('/api/held-bills/:id', attachUser, requirePage('pos'), async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await heldBillsRepository.getById(id);
      if (!existing) {
        return res.status(404).json({ error: 'Held bill not found' });
      }
      const isOwner = existing.created_by && existing.created_by === req.user?.id;
      const isAdminUser = req.user?.role === 'admin';
      if (!isOwner && !isAdminUser) {
        return res.status(403).json({ error: 'You can only rename held bills you created' });
      }

      const label =
        typeof req.body.label === 'string'
          ? req.body.label.trim() || null
          : existing.label;

      await heldBillsRepository.updateLabel(id, label);
      const row = await heldBillsRepository.getById(id);
      res.json(mapHeldBill(row));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/held-bills/:id', attachUser, requirePage('pos'), async (req, res) => {
    try {
      const { id } = req.params;
      const existing = await heldBillsRepository.getById(id);
      if (!existing) {
        return res.status(404).json({ error: 'Held bill not found' });
      }
      const isOwner = existing.created_by && existing.created_by === req.user?.id;
      const isAdminUser = req.user?.role === 'admin';
      if (!isOwner && !isAdminUser) {
        return res.status(403).json({ error: 'You can only delete held bills you created' });
      }
      await heldBillsRepository.delete(id);
      res.json({ message: 'Held bill deleted' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });
}
