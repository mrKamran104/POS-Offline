import express from 'express';
import cors from 'cors';
import Database from 'better-sqlite3';
import { v4 as uuidv4 } from 'uuid';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json());

// Initialize SQLite database
const dbPath = path.join(__dirname, 'data', 'pos.db');
const db = new Database(dbPath);
db.pragma('journal_mode = WAL');

// Create tables
function initializeDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT,
      avatar_url TEXT,
      role TEXT DEFAULT 'user' CHECK(role IN ('admin', 'user')),
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      sku TEXT UNIQUE NOT NULL,
      cost_price REAL DEFAULT 0,
      selling_price REAL DEFAULT 0,
      stock INTEGER DEFAULT 0,
      category TEXT DEFAULT '',
      description TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS customers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT,
      phone TEXT NOT NULL,
      address TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS invoices (
      id TEXT PRIMARY KEY,
      invoice_number TEXT UNIQUE NOT NULL,
      customer_id TEXT,
      customer_name TEXT NOT NULL,
      items TEXT NOT NULL DEFAULT '[]',
      subtotal REAL DEFAULT 0,
      tax REAL DEFAULT 0,
      discount REAL DEFAULT 0,
      total REAL DEFAULT 0,
      profit REAL DEFAULT 0,
      payment_method TEXT DEFAULT 'cash',
      status TEXT DEFAULT 'paid',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (customer_id) REFERENCES customers(id)
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS invoice_settings (
      id TEXT PRIMARY KEY,
      company_name TEXT DEFAULT 'My Company',
      address TEXT DEFAULT '',
      phone TEXT DEFAULT '',
      email TEXT DEFAULT '',
      footer_text TEXT DEFAULT 'Thank you for your business!',
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS about_settings (
      id TEXT PRIMARY KEY,
      logo_url TEXT,
      company_description TEXT,
      additional_info TEXT,
      developer_footer_html TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now'))
    )
  `);

  // Seed default settings if not exists
  const invoiceSettingsExists = db.prepare('SELECT COUNT(*) as count FROM invoice_settings').get();
  if (invoiceSettingsExists.count === 0) {
    db.prepare('INSERT INTO invoice_settings (id, company_name, address, phone, email, footer_text) VALUES (?, ?, ?, ?, ?, ?)').run(uuidv4(), 'POS System', '', '', '', 'Thank you for your business!');
  }

  const aboutSettingsExists = db.prepare('SELECT COUNT(*) as count FROM about_settings').get();
  if (aboutSettingsExists.count === 0) {
    db.prepare('INSERT INTO about_settings (id, company_description, additional_info) VALUES (?, ?, ?)').run(uuidv4(), 'Welcome to our Point of Sale system.', null);
  }

  console.log('Database initialized successfully');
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

    res.json({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
        avatarUrl: user.avatar_url,
        role: user.role
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create user (register)
app.post('/api/auth/register', (req, res) => {
  try {
    const { email, password, fullName, role = 'user' } = req.body;

    const existingUser = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existingUser) {
      return res.status(400).json({ error: 'User with this email already exists' });
    }

    const id = uuidv4();
    const passwordHash = simpleHash(password);

    db.prepare('INSERT INTO users (id, email, password_hash, full_name, role) VALUES (?, ?, ?, ?, ?)').run(id, email, passwordHash, fullName, role);

    res.status(201).json({
      user: {
        id,
        email,
        fullName,
        role
      }
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update password
app.put('/api/auth/password/:userId', (req, res) => {
  try {
    const { userId } = req.params;
    const { newPassword } = req.body;

    const passwordHash = simpleHash(newPassword);
    db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(passwordHash, userId);

    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== USER ROUTES =====================

// Get all users
app.get('/api/users', (req, res) => {
  try {
    const users = db.prepare('SELECT id, email, full_name, role, created_at FROM users ORDER BY created_at DESC').all();
    res.json(users);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get user by ID
app.get('/api/users/:id', (req, res) => {
  try {
    const user = db.prepare('SELECT id, email, full_name, avatar_url, role, created_at FROM users WHERE id = ?').get(req.params.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(user);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update user
app.put('/api/users/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { fullName, avatarUrl, role } = req.body;

    if (fullName !== undefined) {
      db.prepare("UPDATE users SET full_name = ?, updated_at = datetime('now') WHERE id = ?").run(fullName, id);
    }
    if (avatarUrl !== undefined) {
      db.prepare("UPDATE users SET avatar_url = ?, updated_at = datetime('now') WHERE id = ?").run(avatarUrl, id);
    }
    if (role !== undefined) {
      db.prepare("UPDATE users SET role = ?, updated_at = datetime('now') WHERE id = ?").run(role, id);
    }

    const user = db.prepare('SELECT id, email, full_name, avatar_url, role FROM users WHERE id = ?').get(id);
    res.json(user);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete user
app.delete('/api/users/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
    res.json({ message: 'User deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== PRODUCT ROUTES =====================

// Get all products
app.get('/api/products', (req, res) => {
  try {
    const products = db.prepare('SELECT * FROM products ORDER BY created_at DESC').all();
    res.json(products.map(p => ({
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
app.get('/api/products/:id', (req, res) => {
  try {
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
app.post('/api/products', (req, res) => {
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
app.put('/api/products/:id', (req, res) => {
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
app.delete('/api/products/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
    res.json({ message: 'Product deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== CUSTOMER ROUTES =====================

// Get all customers
app.get('/api/customers', (req, res) => {
  try {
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
app.post('/api/customers', (req, res) => {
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
app.put('/api/customers/:id', (req, res) => {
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
app.delete('/api/customers/:id', (req, res) => {
  try {
    db.prepare('DELETE FROM customers WHERE id = ?').run(req.params.id);
    res.json({ message: 'Customer deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ===================== INVOICE ROUTES =====================

// Get all invoices
app.get('/api/invoices', (req, res) => {
  try {
    const invoices = db.prepare('SELECT * FROM invoices ORDER BY created_at DESC').all();
    res.json(invoices.map(i => ({
      id: i.id,
      invoiceNumber: i.invoice_number,
      customerId: i.customer_id,
      customerName: i.customer_name,
      items: JSON.parse(i.items || '[]'),
      subtotal: i.subtotal,
      discount: i.discount,
      total: i.total,
      profit: i.profit,
      createdAt: i.created_at,
      notes: i.notes
    })));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get invoice count
app.get('/api/invoices/count', (req, res) => {
  try {
    const result = db.prepare('SELECT COUNT(*) as count FROM invoices').get();
    res.json({ count: result.count });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create invoice
app.post('/api/invoices', (req, res) => {
  try {
    const { customerId, customerName, items, subtotal, discount, total, profit, notes } = req.body;

    const countResult = db.prepare('SELECT COUNT(*) as count FROM invoices').get();
    const invoiceNumber = `INV-${String(countResult.count + 1).padStart(6, '0')}`;

    const id = uuidv4();
    db.prepare(`INSERT INTO invoices (id, invoice_number, customer_id, customer_name, items, subtotal, discount, total, profit, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, invoiceNumber, customerId || null, customerName, JSON.stringify(items), subtotal, discount, total, profit, notes);

    // Update product stock
    for (const item of items) {
      db.prepare("UPDATE products SET stock = stock - ?, updated_at = datetime('now') WHERE id = ?").run(item.quantity, item.productId);
    }

    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(id);
    res.status(201).json({
      id: invoice.id,
      invoiceNumber: invoice.invoice_number,
      customerId: invoice.customer_id,
      customerName: invoice.customer_name,
      items: JSON.parse(invoice.items || '[]'),
      subtotal: invoice.subtotal,
      discount: invoice.discount,
      total: invoice.total,
      profit: invoice.profit,
      createdAt: invoice.created_at,
      notes: invoice.notes
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete invoice
app.delete('/api/invoices/:id', (req, res) => {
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

// ===================== SETTINGS ROUTES =====================

// Get invoice settings
app.get('/api/settings/invoice', (req, res) => {
  try {
    const settings = db.prepare('SELECT * FROM invoice_settings LIMIT 1').get();
    res.json({
      id: settings.id,
      companyName: settings.company_name,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      footerText: settings.footer_text
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update invoice settings
app.put('/api/settings/invoice/:id', (req, res) => {
  try {
    const { id } = req.params;
    const { companyName, address, phone, email, footerText } = req.body;

    db.prepare("UPDATE invoice_settings SET company_name = ?, address = ?, phone = ?, email = ?, footer_text = ?, updated_at = datetime('now') WHERE id = ?").run(companyName, address, phone, email, footerText, id);

    const settings = db.prepare('SELECT * FROM invoice_settings WHERE id = ?').get(id);
    res.json({
      id: settings.id,
      companyName: settings.company_name,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      footerText: settings.footer_text
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get about settings
app.get('/api/settings/about', (req, res) => {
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
app.put('/api/settings/about/:id', (req, res) => {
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

// Initialize and start server
initializeDatabase();

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`SQLite database: ${dbPath}`);
});
