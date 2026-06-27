import express from 'express';
import cors from 'cors';
import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { runMigrations, CURRENT_SCHEMA_VERSION } from './migrate.js';
import {
  resolvePermissions,
  sanitizePermissionsPayload,
  stripInvoice,
  canReadProducts,
  canReadCustomers,
  canReadInvoices,
  canPerformAction,
  canAccessPage,
} from './permissions.js';
import { createAuthMiddleware } from './middleware/auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;
const APP_VERSION = process.env.APP_VERSION || '1.0.0';
const MAX_USERS = 2;

// Middleware
app.use(cors());
app.use(express.json());

// User data outside app folder (desktop updates won't overwrite shop DB)
const dataDir = process.env.POS_DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });

// Initialize SQLite database
const dbPath = path.join(dataDir, 'pos.db');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

function initializeDatabase() {
  runMigrations(db, dbPath);
  console.log('Database ready:', dbPath);
}

const { attachUser, requireAdmin, requirePage, requireAction, requireSelfOrAdmin } =
  createAuthMiddleware(db);

function formatUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    avatarUrl: row.avatar_url,
    role: row.role,
    createdAt: row.created_at,
    permissions: resolvePermissions(row.role, row.permissions),
  };
}

// Simple hash function for passwords
function simpleHash(password) {
  let hash = 0;
  for (let i = 0; i < password.length; i++) {
    const char = password.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(16);
}

// ===================== AUTH ROUTES =====================

// Check if admin exists
app.get('/api/auth/admin-exists', (req, res) => {
  try {
    const result = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get();
    res.json({ adminExists: result.count > 0 });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Login
app.post('/api/auth/login', (req, res) => {
  try {
    const { email, password } = req.body;
    const passwordHash = simpleHash(password);

    const user = db.prepare('SELECT * FROM users WHERE email = ? AND password_hash = ?').get(email, passwordHash);

    if (!user) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    res.json({ user: formatUser(user) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

function normalizeRole(role) {
  if (role === 'admin') return 'admin';
  return 'cashier';
}

// Create user (register)
app.post('/api/auth/register', (req, res) => {
  try {
    const { email, password, fullName, role: rawRole = 'cashier' } = req.body;
    const role = normalizeRole(rawRole);

    const userCount = db.prepare('SELECT COUNT(*) as count FROM users').get();
    if (userCount.count >= MAX_USERS) {
      return res.status(400).json({ error: 'Maximum 2 users allowed (1 admin + 1 cashier)' });
    }

    if (role === 'admin') {
      const adminCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get();
      if (adminCount.count > 0) {
        return res.status(400).json({ error: 'Admin account already exists' });
      }
    }

    if (role === 'cashier') {
      const adminExists = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get();
      if (adminExists.count === 0) {
        return res.status(400).json({ error: 'Create admin account first' });
      }
      const cashierCount = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'cashier'").get();
      if (cashierCount.count > 0) {
        return res.status(400).json({ error: 'Cashier account already exists' });
      }
    }

    const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existingUser) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    const id = uuidv4();
    const passwordHash = simpleHash(password);

    db.prepare('INSERT INTO users (id, email, password_hash, full_name, role) VALUES (?, ?, ?, ?, ?)').run(id, email, passwordHash, fullName, role);

    res.status(201).json({
      user: formatUser(
        db.prepare('SELECT * FROM users WHERE id = ?').get(id)
      ),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update password
app.put('/api/auth/password/:userId', attachUser, requireSelfOrAdmin('userId'), (req, res) => {
  try {
    const { userId } = req.params;
    const { currentPassword, newPassword } = req.body;

    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ error: 'New password must be at least 6 characters' });
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (currentPassword) {
      const currentHash = simpleHash(currentPassword);
      if (user.password_hash !== currentHash) {
        return res.status(401).json({ error: 'Current password is incorrect' });
      }
    }

    const passwordHash = simpleHash(newPassword);
    db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(passwordHash, userId);

    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== USER ROUTES =====================

// Get all users
app.get('/api/users', attachUser, requireAdmin, (req, res) => {
  try {
    const users = db.prepare('SELECT id, email, full_name, avatar_url, role, permissions, created_at FROM users ORDER BY created_at DESC').all();
    res.json(users.map(formatUser));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get user by ID
app.get('/api/users/:id', attachUser, requireSelfOrAdmin(), (req, res) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(formatUser(user));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update user
app.put('/api/users/:id', attachUser, requireSelfOrAdmin(), (req, res) => {
  try {
    const { id } = req.params;
    const { fullName, avatarUrl, role: rawRole } = req.body;

    if (fullName !== undefined) {
      db.prepare("UPDATE users SET full_name = ?, updated_at = datetime('now') WHERE id = ?").run(fullName, id);
    }
    if (avatarUrl !== undefined) {
      db.prepare("UPDATE users SET avatar_url = ?, updated_at = datetime('now') WHERE id = ?").run(avatarUrl, id);
    }
    if (rawRole !== undefined) {
      if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Only admin can change roles' });
      }
      const role = normalizeRole(rawRole);
      db.prepare("UPDATE users SET role = ?, updated_at = datetime('now') WHERE id = ?").run(role, id);
    }

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(formatUser(user));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update cashier permissions (admin only)
app.put('/api/users/:id/permissions', attachUser, requireAdmin, (req, res) => {
  try {
    const { id } = req.params;
    const { pages, actions } = req.body;

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    if (user.role === 'admin') {
      return res.status(400).json({ error: 'Admin always has full access' });
    }

    const sanitized = sanitizePermissionsPayload(pages, actions);
    db.prepare("UPDATE users SET permissions = ?, updated_at = datetime('now') WHERE id = ?").run(
      JSON.stringify(sanitized),
      id
    );

    const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    res.json(formatUser(updated));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete user
app.delete('/api/users/:id', attachUser, requireAdmin, (req, res) => {
  try {
    db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== PRODUCT ROUTES =====================

// Get all products
app.get('/api/products', attachUser, (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const products = db.prepare('SELECT * FROM products ORDER BY created_at DESC').all();
    res.json(products.map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      costPrice: p.cost_price,
      sellingPrice: p.selling_price,
      stock: p.stock,
      category: p.category,
      description: p.description,
      createdAt: p.created_at,
      updatedAt: p.updated_at
    })));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get product by ID
app.get('/api/products/:id', attachUser, (req, res) => {
  try {
    if (!canReadProducts(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }
    res.json({
      id: product.id,
      name: product.name,
      sku: product.sku,
      costPrice: product.cost_price,
      sellingPrice: product.selling_price,
      stock: product.stock,
      category: product.category,
      description: product.description,
      createdAt: product.created_at,
      updatedAt: product.updated_at
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create product
app.post('/api/products', attachUser, requireAction('products.create'), (req, res) => {
  try {
    const { name, sku, costPrice, sellingPrice, stock, category, description } = req.body;

    const existingSku = db.prepare('SELECT id FROM products WHERE sku = ?').get(sku);
    if (existingSku) {
      return res.status(400).json({ error: 'A product with this SKU already exists' });
    }

    const id = uuidv4();
    db.prepare('INSERT INTO products (id, name, sku, cost_price, selling_price, stock, category, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, name, sku, costPrice, sellingPrice, stock, category || '', description);

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    res.status(201).json({
      id: product.id,
      name: product.name,
      sku: product.sku,
      costPrice: product.cost_price,
      sellingPrice: product.selling_price,
      stock: product.stock,
      category: product.category,
      description: product.description,
      createdAt: product.created_at,
      updatedAt: product.updated_at
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update product
app.put('/api/products/:id', attachUser, requireAction('products.edit'), (req, res) => {
  try {
    const { id } = req.params;
    const { name, sku, costPrice, sellingPrice, stock, category, description } = req.body;

    if (sku) {
      const existingSku = db.prepare('SELECT id FROM products WHERE sku = ? AND id != ?').get(sku, id);
      if (existingSku) {
        return res.status(400).json({ error: 'A product with this SKU already exists' });
      }
    }

    db.prepare("UPDATE products SET name = ?, sku = ?, cost_price = ?, selling_price = ?, stock = ?, category = ?, description = ?, updated_at = datetime('now') WHERE id = ?").run(name, sku, costPrice, sellingPrice, stock, category, description, id);

    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    res.json({
      id: product.id,
      name: product.name,
      sku: product.sku,
      costPrice: product.cost_price,
      sellingPrice: product.selling_price,
      stock: product.stock,
      category: product.category,
      description: product.description,
      createdAt: product.created_at,
      updatedAt: product.updated_at
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete product
app.delete('/api/products/:id', attachUser, requireAction('products.delete'), (req, res) => {
  try {
    db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
    res.json({ message: 'Product deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== CUSTOMER ROUTES =====================

// Get all customers
app.get('/api/customers', attachUser, (req, res) => {
  try {
    if (!canReadCustomers(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const customers = db.prepare('SELECT * FROM customers ORDER BY created_at DESC').all();
    res.json(customers.map(c => ({
      id: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      address: c.address,
      createdAt: c.created_at,
      updatedAt: c.updated_at
    })));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create customer
app.post('/api/customers', attachUser, requireAction('customers.create'), (req, res) => {
  try {
    const { name, email, phone, address } = req.body;
    const id = uuidv4();

    db.prepare('INSERT INTO customers (id, name, email, phone, address) VALUES (?, ?, ?, ?, ?)').run(id, name, email, phone, address);

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    res.status(201).json({
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
      createdAt: customer.created_at,
      updatedAt: customer.updated_at
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update customer
app.put('/api/customers/:id', attachUser, requireAction('customers.edit'), (req, res) => {
  try {
    const { id } = req.params;
    const { name, email, phone, address } = req.body;

    db.prepare("UPDATE customers SET name = ?, email = ?, phone = ?, address = ?, updated_at = datetime('now') WHERE id = ?").run(name, email, phone, address, id);

    const customer = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    res.json({
      id: customer.id,
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      address: customer.address,
      createdAt: customer.created_at,
      updatedAt: customer.updated_at
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete customer
app.delete('/api/customers/:id', attachUser, requireAction('customers.delete'), (req, res) => {
  try {
    db.prepare('DELETE FROM customers WHERE id = ?').run(req.params.id);
    res.json({ message: 'Customer deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== INVOICE ROUTES =====================

function mapInvoice(row, perms) {
  return stripInvoice({
    id: row.id,
    invoiceNumber: row.invoice_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    items: JSON.parse(row.items || '[]'),
    subtotal: row.subtotal,
    discount: row.discount,
    total: row.total,
    profit: row.profit,
    createdAt: row.created_at,
    notes: row.notes
  }, perms);
}

// Get all invoices
app.get('/api/invoices', attachUser, (req, res) => {
  try {
    if (!canReadInvoices(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const invoices = db.prepare('SELECT * FROM invoices ORDER BY created_at DESC').all();
    res.json(invoices.map((i) => mapInvoice(i, req.perms)));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get invoice count
app.get('/api/invoices/count', attachUser, (req, res) => {
  try {
    if (!canReadInvoices(req.perms)) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const result = db.prepare('SELECT COUNT(*) as count FROM invoices').get();
    res.json({ count: result.count });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create invoice
app.post('/api/invoices', attachUser, requirePage('pos'), (req, res) => {
  try {
    const { customerId, customerName, items, subtotal, discount, total, profit, notes } = req.body;

    if (discount > 0 && !req.perms.actions.includes('discount.apply') && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Discount not allowed for this account' });
    }

    const countResult = db.prepare('SELECT COUNT(*) as count FROM invoices').get();
    const invoiceNumber = `INV-${String(countResult.count + 1).padStart(6, '0')}`;

    const id = uuidv4();
    db.prepare(`INSERT INTO invoices (id, invoice_number, customer_id, customer_name, items, subtotal, discount, total, profit, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, invoiceNumber, customerId || null, customerName, JSON.stringify(items), subtotal, discount, total, profit, notes);

    // Update product stock
    for (const item of items) {
      db.prepare("UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?").run(item.quantity, item.productId);
    }

    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
    res.status(201).json(mapInvoice(invoice, req.perms));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete invoice
app.delete('/api/invoices/:id', attachUser, requireAction('invoices.delete'), (req, res) => {
  try {
    const { id } = req.params;

    // Restore stock
    const invoice = db.prepare('SELECT items FROM invoices WHERE id = ?').get(id);
    if (invoice) {
      const items = JSON.parse(invoice.items || '[]');
      for (const item of items) {
        db.prepare("UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?").run(item.quantity, item.productId);
      }
    }

    db.prepare('DELETE FROM invoices WHERE id = ?').run(id);
    res.json({ message: 'Invoice deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== RETURN ROUTES =====================

function formatReturn(row) {
  if (!row) return null;
  return {
    id: row.id,
    returnNumber: row.return_number,
    invoiceId: row.invoice_id,
    invoiceNumber: row.invoice_number,
    customerId: row.customer_id,
    customerName: row.customer_name,
    items: JSON.parse(row.items || '[]'),
    subtotal: row.subtotal,
    total: row.total,
    profitReversed: row.profit_reversed,
    notes: row.notes,
    createdAt: row.created_at,
  };
}

function getReturnedQtyByInvoice(invoiceId) {
  const rows = db.prepare('SELECT items FROM returns WHERE invoice_id = ?').all(invoiceId);
  const map = {};
  for (const row of rows) {
    const items = JSON.parse(row.items || '[]');
    for (const item of items) {
      map[item.productId] = (map[item.productId] || 0) + item.quantity;
    }
  }
  return map;
}

// Returned quantities per product for an invoice
app.get('/api/returns/invoice/:invoiceId', attachUser, (req, res) => {
  try {
    if (
      !canAccessPage(req.perms, 'returns') &&
      !canPerformAction(req.perms, 'returns.create')
    ) {
      return res.status(403).json({ error: 'Access denied' });
    }
    const returned = getReturnedQtyByInvoice(req.params.invoiceId);
    res.json({ returned });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get all returns
app.get('/api/returns', attachUser, requirePage('returns', 'dashboard', 'analytics'), (req, res) => {
  try {
    const rows = db.prepare('SELECT * FROM returns ORDER BY created_at DESC').all();
    res.json(rows.map(formatReturn));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create return
app.post('/api/returns', attachUser, requireAction('returns.create'), (req, res) => {
  try {
    const { invoiceId, items, notes } = req.body;

    if (!invoiceId || !items?.length) {
      return res.status(400).json({ error: 'Invoice and at least one item are required' });
    }

    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId);
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    const soldItems = JSON.parse(invoice.items || '[]');
    const returnedMap = getReturnedQtyByInvoice(invoiceId);
    const returnItems = [];

    for (const item of items) {
      const sold = soldItems.find((s) => s.productId === item.productId);
      if (!sold) {
        return res.status(400).json({ error: `Product "${item.productName || item.productId}" was not on this invoice` });
      }

      const alreadyReturned = returnedMap[item.productId] || 0;
      const maxReturn = sold.quantity - alreadyReturned;

      if (item.quantity <= 0) {
        return res.status(400).json({ error: 'Return quantity must be greater than 0' });
      }
      if (item.quantity > maxReturn) {
        return res.status(400).json({
          error: `Cannot return ${item.quantity} of "${sold.productName}". Max returnable: ${maxReturn}`,
        });
      }

      const lineTotal = sold.sellingPrice * item.quantity;
      returnItems.push({
        productId: sold.productId,
        productName: sold.productName,
        quantity: item.quantity,
        costPrice: sold.costPrice,
        sellingPrice: sold.sellingPrice,
        total: lineTotal,
      });
    }

    const subtotal = returnItems.reduce((sum, i) => sum + i.total, 0);
    const total = subtotal;
    const profitReversed = returnItems.reduce(
      (sum, i) => sum + (i.sellingPrice - i.costPrice) * i.quantity,
      0
    );

    const countResult = db.prepare('SELECT COUNT(*) as count FROM returns').get();
    const returnNumber = `RET-${String(countResult.count + 1).padStart(6, '0')}`;
    const id = uuidv4();

    db.prepare(
      `INSERT INTO returns (id, return_number, invoice_id, invoice_number, customer_id, customer_name, items, subtotal, total, profit_reversed, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      returnNumber,
      invoiceId,
      invoice.invoice_number,
      invoice.customer_id,
      invoice.customer_name,
      JSON.stringify(returnItems),
      subtotal,
      total,
      profitReversed,
      notes || null
    );

    for (const item of returnItems) {
      db.prepare("UPDATE products SET stock = stock + ?, updated_at = datetime('now') WHERE id = ?").run(
        item.quantity,
        item.productId
      );
    }

    const row = db.prepare('SELECT * FROM returns WHERE id = ?').get(id);
    res.status(201).json(formatReturn(row));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete return (admin reversal — removes stock again)
app.delete('/api/returns/:id', attachUser, requireAction('returns.delete'), (req, res) => {
  try {
    const { id } = req.params;
    const row = db.prepare('SELECT items FROM returns WHERE id = ?').get(id);
    if (!row) {
      return res.status(404).json({ error: 'Return not found' });
    }

    const items = JSON.parse(row.items || '[]');
    for (const item of items) {
      db.prepare("UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?").run(
        item.quantity,
        item.productId
      );
    }

    db.prepare('DELETE FROM returns WHERE id = ?').run(id);
    res.json({ message: 'Return deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== SETTINGS ROUTES =====================

// Get invoice settings
app.get('/api/settings/invoice', attachUser, (req, res) => {
  try {
    const settings = db.prepare('SELECT * FROM invoice_settings LIMIT 1').get();
    let templateConfig = {};
    if (settings.template_config) {
      try {
        templateConfig = JSON.parse(settings.template_config);
      } catch {
        templateConfig = {};
      }
    }
    res.json({
      id: settings.id,
      companyName: settings.company_name,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      footerText: settings.footer_text,
      templateConfig,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update invoice settings
app.put('/api/settings/invoice/:id', attachUser, requirePage('settings', 'templates'), (req, res) => {
  try {
    const { id } = req.params;
    const { companyName, address, phone, email, footerText, templateConfig } = req.body;

    const templateJson =
      templateConfig !== undefined ? JSON.stringify(templateConfig) : undefined;

    if (templateJson !== undefined) {
      db.prepare(
        "UPDATE invoice_settings SET company_name = ?, address = ?, phone = ?, email = ?, footer_text = ?, template_config = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(companyName, address, phone, email, footerText, templateJson, id);
    } else {
      db.prepare(
        "UPDATE invoice_settings SET company_name = ?, address = ?, phone = ?, email = ?, footer_text = ?, updated_at = datetime('now') WHERE id = ?"
      ).run(companyName, address, phone, email, footerText, id);
    }

    const settings = db.prepare('SELECT * FROM invoice_settings WHERE id = ?').get(id);
    let parsedTemplate = {};
    if (settings.template_config) {
      try {
        parsedTemplate = JSON.parse(settings.template_config);
      } catch {
        parsedTemplate = {};
      }
    }
    res.json({
      id: settings.id,
      companyName: settings.company_name,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      footerText: settings.footer_text,
      templateConfig: parsedTemplate,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get about settings
app.get('/api/settings/about', attachUser, (req, res) => {
  try {
    const settings = db.prepare('SELECT * FROM about_settings LIMIT 1').get();
    res.json({
      id: settings.id,
      logoUrl: settings.logo_url,
      companyDescription: settings.company_description,
      additionalInfo: settings.additional_info,
      developerFooterHtml: settings.developer_footer_html
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update about settings
app.put('/api/settings/about/:id', attachUser, requirePage('settings'), (req, res) => {
  try {
    const { id } = req.params;
    const { logoUrl, companyDescription, additionalInfo, developerFooterHtml } = req.body;

    db.prepare("UPDATE about_settings SET logo_url = ?, company_description = ?, additional_info = ?, developer_footer_html = ?, updated_at = datetime('now') WHERE id = ?").run(logoUrl, companyDescription, additionalInfo, developerFooterHtml, id);

    const settings = db.prepare('SELECT * FROM about_settings WHERE id = ?').get(id);
    res.json({
      id: settings.id,
      logoUrl: settings.logo_url,
      companyDescription: settings.company_description,
      additionalInfo: settings.additional_info,
      developerFooterHtml: settings.developer_footer_html
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ ok: true });
});

// App & database version (desktop updates / support)
app.get('/api/app/info', (req, res) => {
  try {
    const schemaRow = db.prepare('SELECT version FROM schema_version ORDER BY id DESC LIMIT 1').get();
    res.json({
      appVersion: APP_VERSION,
      schemaVersion: schemaRow?.version ?? CURRENT_SCHEMA_VERSION,
      targetSchemaVersion: CURRENT_SCHEMA_VERSION,
      isDesktop: process.env.IS_DESKTOP === '1',
      dataDir,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Serve frontend (desktop: DIST_PATH from Electron; dev web: ../dist or Vite on :8080)
const distPath = process.env.DIST_PATH || path.join(__dirname, '..', 'dist');
const indexHtml = path.join(distPath, 'index.html');

if (fs.existsSync(indexHtml)) {
  app.use(express.static(distPath));
  // SPA fallback — must not use next() or "Cannot GET /" appears for client routes
  app.get(/^(?!\/api).*/, (req, res) => {
    res.sendFile(indexHtml);
  });
  console.log('Serving UI from:', distPath);
} else if (process.env.IS_DESKTOP !== '1') {
  app.get('/', (req, res) => {
    res.type('html').send(`
      <!DOCTYPE html>
      <html><body style="font-family:sans-serif;padding:2rem">
        <h1>POS API Server</h1>
        <p>Backend is running. Open the app UI at:
          <a href="http://localhost:8080"><strong>http://localhost:8080</strong></a>
        </p>
      </body></html>
    `);
  });
} else {
  console.error('Desktop mode but dist not found at:', distPath);
}

// Initialize and start server
initializeDatabase();

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`SQLite database: ${dbPath}`);
});
