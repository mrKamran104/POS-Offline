import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';

let db: SqlJsDatabase | null = null;
let initPromise: Promise<SqlJsDatabase> | null = null;

export interface DbUser {
  id: string;
  email: string;
  password_hash: string;
  full_name: string | null;
  avatar_url: string | null;
  role: 'admin' | 'user';
  created_at: string;
  updated_at: string;
}

export interface DbProduct {
  id: string;
  name: string;
  sku: string;
  cost_price: number;
  selling_price: number;
  stock: number;
  category: string;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbCustomer {
  id: string;
  name: string;
  email: string | null;
  phone: string;
  address: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbInvoice {
  id: string;
  invoice_number: string;
  customer_id: string | null;
  customer_name: string;
  items: string;
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  profit: number;
  payment_method: string;
  status: string;
  notes: string | null;
  created_at: string;
}

export interface DbInvoiceSettings {
  id: string;
  company_name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  footer_text: string | null;
  created_at: string;
  updated_at: string;
}

export interface DbAboutSettings {
  id: string;
  logo_url: string | null;
  company_description: string | null;
  additional_info: string | null;
  developer_footer_html: string | null;
  created_at: string;
  updated_at: string;
}

function generateUUID(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0;
    const v = c === 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function simpleHash(password: string): string {
  let hash = 0;
  for (let i = 0; i < password.length; i++) {
    const char = password.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(16);
}

export async function initDatabase(): Promise<SqlJsDatabase> {
  if (db) return db;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const SQL = await initSqlJs({
      locateFile: (file) => `https://sql.js.org/dist/${file}`
    });

    const savedData = localStorage.getItem('pos_sqlite_db');
    if (savedData) {
      try {
        const binaryArray = new Uint8Array(
          atob(savedData).split('').map(c => c.charCodeAt(0))
        );
        db = new SQL.Database(binaryArray);
      } catch (e) {
        console.error('Failed to load saved database, creating new one:', e);
        db = new SQL.Database();
        createTables(db);
      }
    } else {
      db = new SQL.Database();
      createTables(db);
      seedDefaultData(db);
    }

    return db;
  })();

  return initPromise;
}

function createTables(db: SqlJsDatabase) {
  db.run(`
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

  db.run(`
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

  db.run(`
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

  db.run(`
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

  db.run(`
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

  db.run(`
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

  saveDatabase();
}

function seedDefaultData(db: SqlJsDatabase) {
  const invoiceSettingsId = generateUUID();
  db.run(
    `INSERT INTO invoice_settings (id, company_name, address, phone, email, footer_text) VALUES (?, ?, ?, ?, ?, ?)`,
    [invoiceSettingsId, 'POS System', '', '', '', 'Thank you for your business!']
  );

  const aboutSettingsId = generateUUID();
  db.run(
    `INSERT INTO about_settings (id, company_description, additional_info) VALUES (?, ?, ?)`,
    [aboutSettingsId, 'Welcome to our Point of Sale system.', null]
  );

  saveDatabase();
}

export function saveDatabase() {
  if (!db) return;
  try {
    const data = db.export();
    const buffer = new Uint8Array(data);
    const base64 = btoa(String.fromCharCode(...buffer));
    localStorage.setItem('pos_sqlite_db', base64);
  } catch (e) {
    console.error('Failed to save database:', e);
  }
}

export function getDb(): SqlJsDatabase {
  if (!db) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return db;
}

export async function query<T>(sql: string, params: any[] = []): Promise<T[]> {
  const db = getDb();
  const stmt = db.prepare(sql);
  stmt.bind(params);

  const results: T[] = [];
  while (stmt.step()) {
    const row = stmt.getAsObject();
    results.push(row as T);
  }
  stmt.free();

  return results;
}

export async function queryOne<T>(sql: string, params: any[] = []): Promise<T | null> {
  const results = await query<T>(sql, params);
  return results.length > 0 ? results[0] : null;
}

export async function run(sql: string, params: any[] = []): Promise<void> {
  const db = getDb();
  db.run(sql, params);
  saveDatabase();
}

export async function runWithId(sql: string, params: any[] = []): Promise<string> {
  const id = generateUUID();
  const db = getDb();
  db.run(sql, [id, ...params]);
  saveDatabase();
  return id;
}

export { generateUUID, simpleHash };

export const dbApi = {
  async createUser(email: string, password: string, fullName: string, role: 'admin' | 'user' = 'user'): Promise<DbUser> {
    const id = generateUUID();
    const passwordHash = simpleHash(password);
    await run(
      `INSERT INTO users (id, email, password_hash, full_name, role) VALUES (?, ?, ?, ?, ?)`,
      [id, email, passwordHash, fullName, role]
    );

    const user = await queryOne<DbUser>('SELECT * FROM users WHERE id = ?', [id]);
    return user!;
  },

  async getUserByEmail(email: string): Promise<DbUser | null> {
    return queryOne<DbUser>('SELECT * FROM users WHERE email = ?', [email]);
  },

  async getUserById(id: string): Promise<DbUser | null> {
    return queryOne<DbUser>('SELECT * FROM users WHERE id = ?', [id]);
  },

  async updateUser(id: string, updates: Partial<DbUser>): Promise<void> {
    const fields: string[] = [];
    const values: any[] = [];

    if (updates.full_name !== undefined) {
      fields.push('full_name = ?');
      values.push(updates.full_name);
    }
    if (updates.avatar_url !== undefined) {
      fields.push('avatar_url = ?');
      values.push(updates.avatar_url);
    }
    if (updates.password_hash !== undefined) {
      fields.push('password_hash = ?');
      values.push(updates.password_hash);
    }

    if (fields.length > 0) {
      fields.push("updated_at = datetime('now')");
      values.push(id);
      await run(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`, values);
    }
  },

  async checkPassword(email: string, password: string): Promise<DbUser | null> {
    const user = await this.getUserByEmail(email);
    if (!user) return null;

    const passwordHash = simpleHash(password);
    if (user.password_hash !== passwordHash) return null;

    return user;
  },

  async adminExists(): Promise<boolean> {
    const result = await queryOne<{ count: number }>(
      "SELECT COUNT(*) as count FROM users WHERE role = 'admin'"
    );
    return (result?.count || 0) > 0;
  },

  async getProducts(): Promise<DbProduct[]> {
    return query<DbProduct>('SELECT * FROM products ORDER BY created_at DESC');
  },

  async getProductById(id: string): Promise<DbProduct | null> {
    return queryOne<DbProduct>('SELECT * FROM products WHERE id = ?', [id]);
  },

  async getProductBySku(sku: string): Promise<DbProduct | null> {
    return queryOne<DbProduct>('SELECT * FROM products WHERE sku = ?', [sku]);
  },

  async createProduct(product: Omit<DbProduct, 'id' | 'created_at' | 'updated_at'>): Promise<DbProduct> {
    const id = generateUUID();
    await run(
      `INSERT INTO products (id, name, sku, cost_price, selling_price, stock, category, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, product.name, product.sku, product.cost_price, product.selling_price, product.stock, product.category, product.description]
    );

    const result = await this.getProductById(id);
    return result!;
  },

  async updateProduct(id: string, updates: Partial<DbProduct>): Promise<void> {
    const fields: string[] = [];
    const values: any[] = [];

    if (updates.name !== undefined) { fields.push('name = ?'); values.push(updates.name); }
    if (updates.sku !== undefined) { fields.push('sku = ?'); values.push(updates.sku); }
    if (updates.cost_price !== undefined) { fields.push('cost_price = ?'); values.push(updates.cost_price); }
    if (updates.selling_price !== undefined) { fields.push('selling_price = ?'); values.push(updates.selling_price); }
    if (updates.stock !== undefined) { fields.push('stock = ?'); values.push(updates.stock); }
    if (updates.category !== undefined) { fields.push('category = ?'); values.push(updates.category); }
    if (updates.description !== undefined) { fields.push('description = ?'); values.push(updates.description); }

    if (fields.length > 0) {
      fields.push("updated_at = datetime('now')");
      values.push(id);
      await run(`UPDATE products SET ${fields.join(', ')} WHERE id = ?`, values);
    }
  },

  async deleteProduct(id: string): Promise<void> {
    await run('DELETE FROM products WHERE id = ?', [id]);
  },

  async getCustomers(): Promise<DbCustomer[]> {
    return query<DbCustomer>('SELECT * FROM customers ORDER BY created_at DESC');
  },

  async getCustomerById(id: string): Promise<DbCustomer | null> {
    return queryOne<DbCustomer>('SELECT * FROM customers WHERE id = ?', [id]);
  },

  async createCustomer(customer: Omit<DbCustomer, 'id' | 'created_at' | 'updated_at'>): Promise<DbCustomer> {
    const id = generateUUID();
    await run(
      `INSERT INTO customers (id, name, email, phone, address) VALUES (?, ?, ?, ?, ?)`,
      [id, customer.name, customer.email, customer.phone, customer.address]
    );

    const result = await this.getCustomerById(id);
    return result!;
  },

  async updateCustomer(id: string, updates: Partial<DbCustomer>): Promise<void> {
    const fields: string[] = [];
    const values: any[] = [];

    if (updates.name !== undefined) { fields.push('name = ?'); values.push(updates.name); }
    if (updates.email !== undefined) { fields.push('email = ?'); values.push(updates.email); }
    if (updates.phone !== undefined) { fields.push('phone = ?'); values.push(updates.phone); }
    if (updates.address !== undefined) { fields.push('address = ?'); values.push(updates.address); }

    if (fields.length > 0) {
      fields.push("updated_at = datetime('now')");
      values.push(id);
      await run(`UPDATE customers SET ${fields.join(', ')} WHERE id = ?`, values);
    }
  },

  async deleteCustomer(id: string): Promise<void> {
    await run('DELETE FROM customers WHERE id = ?', [id]);
  },

  async getInvoices(): Promise<DbInvoice[]> {
    return query<DbInvoice>('SELECT * FROM invoices ORDER BY created_at DESC');
  },

  async getInvoiceById(id: string): Promise<DbInvoice | null> {
    return queryOne<DbInvoice>('SELECT * FROM invoices WHERE id = ?', [id]);
  },

  async getInvoiceCount(): Promise<number> {
    const result = await queryOne<{ count: number }>('SELECT COUNT(*) as count FROM invoices');
    return result?.count || 0;
  },

  async createInvoice(invoice: Omit<DbInvoice, 'id' | 'invoice_number'>, invoiceNumber: string): Promise<DbInvoice> {
    const id = generateUUID();
    await run(
      `INSERT INTO invoices (id, invoice_number, customer_id, customer_name, items, subtotal, tax, discount, total, profit, payment_method, status, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, invoiceNumber, invoice.customer_id, invoice.customer_name, invoice.items, invoice.subtotal, invoice.tax, invoice.discount, invoice.total, invoice.profit, invoice.payment_method, invoice.status, invoice.notes]
    );

    const result = await this.getInvoiceById(id);
    return result!;
  },

  async updateInvoice(id: string, updates: Partial<DbInvoice>): Promise<void> {
    const fields: string[] = [];
    const values: any[] = [];

    if (updates.customer_id !== undefined) { fields.push('customer_id = ?'); values.push(updates.customer_id); }
    if (updates.customer_name !== undefined) { fields.push('customer_name = ?'); values.push(updates.customer_name); }
    if (updates.items !== undefined) { fields.push('items = ?'); values.push(updates.items); }
    if (updates.subtotal !== undefined) { fields.push('subtotal = ?'); values.push(updates.subtotal); }
    if (updates.tax !== undefined) { fields.push('tax = ?'); values.push(updates.tax); }
    if (updates.discount !== undefined) { fields.push('discount = ?'); values.push(updates.discount); }
    if (updates.total !== undefined) { fields.push('total = ?'); values.push(updates.total); }
    if (updates.profit !== undefined) { fields.push('profit = ?'); values.push(updates.profit); }
    if (updates.notes !== undefined) { fields.push('notes = ?'); values.push(updates.notes); }

    if (fields.length > 0) {
      values.push(id);
      await run(`UPDATE invoices SET ${fields.join(', ')} WHERE id = ?`, values);
    }
  },

  async deleteInvoice(id: string): Promise<void> {
    await run('DELETE FROM invoices WHERE id = ?', [id]);
  },

  async getInvoiceSettings(): Promise<DbInvoiceSettings | null> {
    return queryOne<DbInvoiceSettings>('SELECT * FROM invoice_settings LIMIT 1');
  },

  async updateInvoiceSettings(id: string, updates: Partial<DbInvoiceSettings>): Promise<void> {
    const fields: string[] = [];
    const values: any[] = [];

    if (updates.company_name !== undefined) { fields.push('company_name = ?'); values.push(updates.company_name); }
    if (updates.address !== undefined) { fields.push('address = ?'); values.push(updates.address); }
    if (updates.phone !== undefined) { fields.push('phone = ?'); values.push(updates.phone); }
    if (updates.email !== undefined) { fields.push('email = ?'); values.push(updates.email); }
    if (updates.footer_text !== undefined) { fields.push('footer_text = ?'); values.push(updates.footer_text); }

    if (fields.length > 0) {
      fields.push("updated_at = datetime('now')");
      values.push(id);
      await run(`UPDATE invoice_settings SET ${fields.join(', ')} WHERE id = ?`, values);
    }
  },

  async getAboutSettings(): Promise<DbAboutSettings | null> {
    return queryOne<DbAboutSettings>('SELECT * FROM about_settings LIMIT 1');
  },

  async updateAboutSettings(id: string, updates: Partial<DbAboutSettings>): Promise<void> {
    const fields: string[] = [];
    const values: any[] = [];

    if (updates.logo_url !== undefined) { fields.push('logo_url = ?'); values.push(updates.logo_url); }
    if (updates.company_description !== undefined) { fields.push('company_description = ?'); values.push(updates.company_description); }
    if (updates.additional_info !== undefined) { fields.push('additional_info = ?'); values.push(updates.additional_info); }
    if (updates.developer_footer_html !== undefined) { fields.push('developer_footer_html = ?'); values.push(updates.developer_footer_html); }

    if (fields.length > 0) {
      fields.push("updated_at = datetime('now')");
      values.push(id);
      await run(`UPDATE about_settings SET ${fields.join(', ')} WHERE id = ?`, values);
    }
  },
};
