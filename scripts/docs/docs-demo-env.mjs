/**
 * Shared isolated demo environment for doc screenshots & promo videos.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const root = path.join(__dirname, '..', '..');

export const DOC_EMAIL = 'docs@payilo.local';
export const DOC_PASSWORD = 'docs123456';

export const PHARMACY_EDITION = {
  id: 'pharmacy',
  shopType: 'pharmacy',
  productName: 'Payilo Pharmacy',
  uiPort: 8095,
  apiPort: 3015,
};

export const RETAIL_EDITION = {
  id: 'retail',
  shopType: 'general',
  productName: 'Payilo Retail',
  uiPort: 8096,
  apiPort: 3016,
};

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export function spawnProc(label, command, args, env, cwd = root) {
  const child = spawn(command, args, {
    cwd,
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
  });
  child.stdout?.on('data', (d) => process.stdout.write(`[${label}] ${d}`));
  child.stderr?.on('data', (d) => process.stderr.write(`[${label}] ${d}`));
  return child;
}

export async function waitForHealth(port, attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await sleep(500);
  }
  throw new Error(`Backend not ready on port ${port}`);
}

export async function waitForUi(port, attempts = 60) {
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await sleep(500);
  }
  throw new Error(`Frontend not ready on port ${port}`);
}

export function killProc(child, label) {
  if (!child || child.killed) return;
  try {
    child.kill('SIGTERM');
  } catch {
    /* ignore */
  }
  console.log(`Stopped ${label}`);
}

export async function api(port, token, method, pathName, body) {
  const res = await fetch(`http://127.0.0.1:${port}${pathName}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`${method} ${pathName} → ${res.status}: ${text.slice(0, 300)}`);
  }
  return json;
}

export function killPort(port) {
  try {
    const out = execFileSync('lsof', ['-ti', `:${port}`], { encoding: 'utf8' }).trim();
    if (!out) return;
    for (const pid of out.split('\n').filter(Boolean)) {
      try {
        process.kill(Number(pid), 'SIGTERM');
      } catch {
        /* ignore */
      }
    }
  } catch {
    /* nothing listening */
  }
}

export async function setupEdition(edition) {
  try {
    const json = await api(edition.apiPort, null, 'POST', '/api/auth/setup', {
      email: DOC_EMAIL,
      password: DOC_PASSWORD,
      fullName: 'Documentation Admin',
      companyName: edition.id === 'pharmacy' ? 'Al-Shifa Medical Store' : 'City Mart Retail',
      phone: '0300-1234567',
      address: '12 Mall Road, Lahore',
      shopType: edition.shopType,
    });
    return { token: json.token, user: json.user, loginAt: json.loginAt ?? null };
  } catch (err) {
    if (!String(err.message).includes('Setup already completed')) throw err;
    const json = await api(edition.apiPort, null, 'POST', '/api/auth/login', {
      email: DOC_EMAIL,
      password: DOC_PASSWORD,
    });
    return { token: json.token, user: json.user, loginAt: json.loginAt ?? null };
  }
}

async function enableAllModules(edition, token) {
  const settings = await api(edition.apiPort, token, 'GET', '/api/settings/invoice');
  const tpl =
    typeof settings.templateConfig === 'object' && settings.templateConfig
      ? settings.templateConfig
      : typeof settings.template_config === 'string'
        ? JSON.parse(settings.template_config || '{}')
        : settings.templateConfig || {};

  await api(edition.apiPort, token, 'PUT', `/api/settings/invoice/${settings.id}`, {
    templateConfig: {
      ...tpl,
      enableCustomers: true,
      enableSuppliers: true,
      enablePurchases: true,
      enableQuotations: true,
      enableDayClose: true,
    },
  });
}

function pharmacyProducts() {
  return [
    {
      name: 'Panadol 500mg',
      sku: 'MED-PAN-500',
      barcode: '8901000001001',
      genericName: 'Paracetamol',
      unit: 'Strip',
      unitsPerPack: 10,
      packSize: "10's",
      looseQty: 0,
      sellingPrice: 120,
      costPrice: 95,
      stock: 48,
      reorderLevel: 10,
      batchNo: 'PN26A01',
      expiryDate: '2027-06-30',
      category: 'Analgesic',
      company: 'GSK',
    },
    {
      name: 'Augmentin 625mg',
      sku: 'MED-AUG-625',
      barcode: '8901000001002',
      genericName: 'Amoxicillin + Clavulanate',
      unit: 'Strip',
      unitsPerPack: 6,
      packSize: "6's",
      looseQty: 0,
      sellingPrice: 380,
      costPrice: 310,
      stock: 24,
      reorderLevel: 6,
      batchNo: 'AG26B12',
      expiryDate: '2027-11-30',
      category: 'Antibiotic',
      company: 'GSK',
    },
    {
      name: 'Disprin',
      sku: 'MED-DIS-001',
      barcode: '8901000001003',
      genericName: 'Aspirin',
      unit: 'Strip',
      unitsPerPack: 10,
      packSize: "10's",
      looseQty: 0,
      sellingPrice: 45,
      costPrice: 32,
      stock: 60,
      reorderLevel: 12,
      batchNo: 'DS26C03',
      expiryDate: '2028-01-31',
      category: 'Analgesic',
      company: 'Reckitt',
    },
    {
      name: 'Flagyl 400mg',
      sku: 'MED-FLG-400',
      barcode: '8901000001004',
      genericName: 'Metronidazole',
      unit: 'Strip',
      unitsPerPack: 10,
      packSize: "10's",
      looseQty: 0,
      sellingPrice: 95,
      costPrice: 70,
      stock: 30,
      reorderLevel: 8,
      batchNo: 'FL26D08',
      expiryDate: '2027-09-30',
      category: 'Antibiotic',
      company: 'Sanofi',
    },
  ];
}

function retailProducts() {
  return [
    {
      name: 'Basmati Rice 5kg',
      sku: 'GRO-RICE-5',
      barcode: '8902000002001',
      unit: 'Pcs',
      sellingPrice: 1450,
      costPrice: 1200,
      wholesalePrice: 1350,
      stock: 40,
      reorderLevel: 8,
      category: 'Grocery',
    },
    {
      name: 'Cooking Oil 1L',
      sku: 'GRO-OIL-1L',
      barcode: '8902000002002',
      unit: 'Pcs',
      sellingPrice: 520,
      costPrice: 440,
      wholesalePrice: 490,
      stock: 55,
      reorderLevel: 10,
      category: 'Grocery',
    },
    {
      name: 'Surf Excel 1kg',
      sku: 'HPC-SURF-1',
      barcode: '8902000002003',
      unit: 'Pcs',
      sellingPrice: 680,
      costPrice: 560,
      wholesalePrice: 640,
      stock: 28,
      reorderLevel: 5,
      category: 'Household',
    },
    {
      name: 'Nestle Milk Pack 1L',
      sku: 'DAI-MILK-1',
      barcode: '8902000002004',
      unit: 'Pcs',
      sellingPrice: 280,
      costPrice: 240,
      wholesalePrice: 265,
      stock: 70,
      reorderLevel: 12,
      category: 'Dairy',
    },
  ];
}

async function listProducts(edition, token) {
  const data = await api(edition.apiPort, token, 'GET', '/api/products');
  return Array.isArray(data) ? data : data?.items || [];
}

async function ensureProduct(edition, token, product) {
  try {
    return await api(edition.apiPort, token, 'POST', '/api/products', product);
  } catch (err) {
    const msg = String(err.message || '');
    if (!/already exists|duplicate|400/i.test(msg)) throw err;
    const rows = await listProducts(edition, token);
    const sku = String(product.sku || '').toUpperCase();
    const existing = rows.find((p) => String(p.sku || '').toUpperCase() === sku);
    if (!existing) throw err;
    return existing;
  }
}

async function ensureCustomer(edition, token, customer) {
  try {
    return await api(edition.apiPort, token, 'POST', '/api/customers', customer);
  } catch (err) {
    const msg = String(err.message || '');
    if (!/already exists|duplicate|400/i.test(msg)) throw err;
    return null;
  }
}

async function ensureSupplier(edition, token, supplier) {
  try {
    return await api(edition.apiPort, token, 'POST', '/api/suppliers', supplier);
  } catch (err) {
    const msg = String(err.message || '');
    if (!/already exists|duplicate|400/i.test(msg)) throw err;
    const data = await api(edition.apiPort, token, 'GET', '/api/suppliers');
    const rows = Array.isArray(data) ? data : data?.items || [];
    const phone = String(supplier.phone || '').replace(/\D/g, '');
    const existing = rows.find(
      (s) => String(s.phone || '').replace(/\D/g, '') === phone || s.name === supplier.name
    );
    if (!existing) throw err;
    return existing;
  }
}

export async function seedDemoData(edition, token) {
  await enableAllModules(edition, token);

  const products = edition.id === 'pharmacy' ? pharmacyProducts() : retailProducts();
  const createdProducts = [];
  for (const product of products) {
    const row = await ensureProduct(edition, token, product);
    createdProducts.push(row);
  }

  const customers = [
    {
      name: 'Ahmed Khan',
      phone: '03001112233',
      address: 'Gulberg III, Lahore',
      openingBalance: 2500,
      notes: 'Regular credit customer',
    },
    {
      name: 'Fatima Bibi',
      phone: '03225556677',
      address: 'Model Town',
      openingBalance: 0,
    },
  ];
  for (const c of customers) {
    await ensureCustomer(edition, token, c);
  }

  const suppliers = [
    {
      name: edition.id === 'pharmacy' ? 'Getz Pharma Dist.' : 'Metro Cash & Carry',
      phone: '042111222333',
      company: edition.id === 'pharmacy' ? 'Getz Pharma' : 'Metro Pakistan',
      address: 'Industrial Area',
      openingBalance: 15000,
    },
    {
      name: edition.id === 'pharmacy' ? 'Hilton Pharma' : 'Unilever Foods',
      phone: '042333444555',
      company: edition.id === 'pharmacy' ? 'Hilton' : 'Unilever',
      address: 'Korangi',
      openingBalance: 0,
    },
  ];
  const createdSuppliers = [];
  for (const s of suppliers) {
    const row = await ensureSupplier(edition, token, s);
    if (row) createdSuppliers.push(row);
  }

  // Pharmacy: purchase on Augmentin (+5 strips). Retail: purchase on Cooking Oil (+10 pcs).
  const firstSupplier = createdSuppliers[0];
  if (firstSupplier?.id && edition.id === 'pharmacy') {
    const augmentin = createdProducts.find((p) => (p.sku || p.SKU) === 'MED-AUG-625');
    if (augmentin?.id) {
      try {
        await api(edition.apiPort, token, 'POST', '/api/purchases', {
          supplierId: firstSupplier.id,
          items: [
            {
              productId: augmentin.id,
              productName: augmentin.name,
              quantity: 5,
              receivedQty: 5,
              tradePrice: Number(augmentin.costPrice ?? augmentin.cost_price) || 310,
              batchNo: 'AG26B12',
              expiryDate: '2027-11-30',
            },
          ],
          discount: 0,
          notes: 'Demo stock-in for documentation',
          paidAmount: 0,
        });
      } catch (err) {
        console.warn(`Purchase seed warning: ${err.message}`);
      }
    }
  }
  if (firstSupplier?.id && edition.id === 'retail') {
    const oil = createdProducts.find((p) => (p.sku || p.SKU) === 'GRO-OIL-1L');
    if (oil?.id) {
      try {
        await api(edition.apiPort, token, 'POST', '/api/purchases', {
          supplierId: firstSupplier.id,
          items: [
            {
              productId: oil.id,
              productName: oil.name,
              quantity: 10,
              receivedQty: 10,
              tradePrice: Number(oil.costPrice ?? oil.cost_price) || 440,
            },
          ],
          discount: 0,
          notes: 'Demo stock-in for documentation',
          paidAmount: 0,
        });
      } catch (err) {
        console.warn(`Purchase seed warning: ${err.message}`);
      }
    }
  }

  // Sample sale — not on the item used in POS demo (Pharmacy: Disprin, Retail: Milk)
  if (edition.id === 'pharmacy') {
    const disprin = createdProducts.find((p) => (p.sku || p.SKU) === 'MED-DIS-001');
    if (disprin?.id) {
      try {
        const price = Number(disprin.sellingPrice ?? disprin.selling_price) || 45;
        const cost = Number(disprin.costPrice ?? disprin.cost_price) || 32;
        await api(edition.apiPort, token, 'POST', '/api/invoices', {
          customerName: 'Walk-in Customer',
          items: [
            {
              productId: disprin.id,
              productName: disprin.name,
              quantity: 1,
              sellingPrice: price,
              costPrice: cost,
              total: price,
              saleUnit: 'strip',
              unitsPerPack: Number(disprin.unitsPerPack ?? disprin.units_per_pack) || 10,
            },
          ],
          subtotal: price,
          discount: 0,
          tax: 0,
          total: price,
          profit: Math.round((price - cost) * 100) / 100,
          paymentMethod: 'cash',
          cashAmount: price,
          salesman: 'Documentation Admin',
        });
      } catch (err) {
        console.warn(`Sale seed warning: ${err.message}`);
      }
    }
  }
  if (edition.id === 'retail') {
    const milk = createdProducts.find((p) => (p.sku || p.SKU) === 'DAI-MILK-1');
    if (milk?.id) {
      try {
        const price = Number(milk.sellingPrice ?? milk.selling_price) || 280;
        const cost = Number(milk.costPrice ?? milk.cost_price) || 240;
        await api(edition.apiPort, token, 'POST', '/api/invoices', {
          customerName: 'Walk-in Customer',
          items: [
            {
              productId: milk.id,
              productName: milk.name,
              quantity: 1,
              sellingPrice: price,
              costPrice: cost,
              total: price,
            },
          ],
          subtotal: price,
          discount: 0,
          tax: 0,
          total: price,
          profit: Math.round((price - cost) * 100) / 100,
          paymentMethod: 'cash',
          cashAmount: price,
          salesman: 'Documentation Admin',
        });
      } catch (err) {
        console.warn(`Sale seed warning: ${err.message}`);
      }
    }
  }

  try {
    await api(edition.apiPort, token, 'POST', '/api/expenses', {
      category: 'rent',
      description: 'Shop rent — demo',
      amount: 25000,
      method: 'cash',
    });
    await api(edition.apiPort, token, 'POST', '/api/expenses', {
      category: 'utilities',
      description: 'Electricity bill',
      amount: 8500,
      method: 'bank',
    });
  } catch (err) {
    console.warn(`Expense seed warning: ${err.message}`);
  }

  if (edition.id === 'pharmacy') {
    await validatePharmacySeed(edition, token);
  } else if (edition.id === 'retail') {
    await validateRetailSeed(edition, token);
  }

  console.log(`  Seeded ${createdProducts.length} products for ${edition.productName}`);
}

/** Final demo stock after purchase (+5 Augmentin) and sample sale (−1 Disprin strip). */
function pharmacyFinalStockExpectations() {
  return pharmacyProducts().map((p) => {
    if (p.sku === 'MED-AUG-625') return { ...p, stock: 29 };
    if (p.sku === 'MED-DIS-001') return { ...p, stock: 59 };
    return p;
  });
}

/** Verify stock / batch / expiry in DB match demo seed intent. */
async function validatePharmacySeed(edition, token) {
  const expectedProducts = pharmacyFinalStockExpectations();
  const rows = await api(edition.apiPort, token, 'GET', '/api/products');
  const list = Array.isArray(rows) ? rows : rows?.items || [];

  for (const exp of expectedProducts) {
    const row = list.find((p) => String(p.sku || p.SKU).toUpperCase() === exp.sku);
    if (!row) throw new Error(`Seed validation: product ${exp.sku} missing`);

    const stock = Number(row.stock ?? row.Stock ?? 0);
    const pack = Number(row.unitsPerPack ?? row.units_per_pack ?? 0);
    const expDate = String(row.expiryDate ?? row.expiry_date ?? '').slice(0, 10);
    const wantDate = String(exp.expiryDate).slice(0, 10);

    if (stock !== exp.stock) {
      throw new Error(
        `Seed validation: ${exp.sku} stock ${stock} strips, expected ${exp.stock} (check unitsPerPack / batch)`
      );
    }
    if (pack !== exp.unitsPerPack) {
      throw new Error(`Seed validation: ${exp.sku} unitsPerPack ${pack}, expected ${exp.unitsPerPack}`);
    }
    if (expDate !== wantDate) {
      throw new Error(`Seed validation: ${exp.sku} expiry ${expDate}, expected ${wantDate}`);
    }

    const batches = await api(edition.apiPort, token, 'GET', `/api/products/${row.id}/batches`);
    const batchList = Array.isArray(batches) ? batches : [];
    const batch = batchList.find((b) => String(b.batchNo || b.batch_no) === exp.batchNo);
    if (!batch) {
      throw new Error(`Seed validation: ${exp.sku} batch ${exp.batchNo} missing in product_batches`);
    }
    const bQty = Number(batch.quantity ?? 0);
    const bExp = String(batch.expiryDate ?? batch.expiry_date ?? '').slice(0, 10);
    if (bQty !== exp.stock) {
      throw new Error(`Seed validation: ${exp.sku} batch qty ${bQty}, expected ${exp.stock} strips`);
    }
    if (bExp !== wantDate) {
      throw new Error(`Seed validation: ${exp.sku} batch expiry ${bExp}, expected ${wantDate}`);
    }
  }

  console.log('  ✓ Pharmacy seed validated (stock, unitsPerPack, batch, expiry match DB)');
}

function retailFinalStockExpectations() {
  return retailProducts().map((p) => {
    if (p.sku === 'GRO-OIL-1L') return { ...p, stock: 65 };
    if (p.sku === 'DAI-MILK-1') return { ...p, stock: 69 };
    return p;
  });
}

async function validateRetailSeed(edition, token) {
  const expectedProducts = retailFinalStockExpectations();
  const rows = await api(edition.apiPort, token, 'GET', '/api/products');
  const list = Array.isArray(rows) ? rows : rows?.items || [];

  for (const exp of expectedProducts) {
    const row = list.find((p) => String(p.sku || p.SKU).toUpperCase() === exp.sku);
    if (!row) throw new Error(`Seed validation: product ${exp.sku} missing`);

    const stock = Number(row.stock ?? 0);
    if (stock !== exp.stock) {
      throw new Error(`Seed validation: ${exp.sku} stock ${stock}, expected ${exp.stock}`);
    }
  }

  console.log('  ✓ Retail seed validated (stock matches DB)');
}

/**
 * Start backend + vite with fresh demo DB. Returns session + cleanup handles.
 */
export async function startDemoEnvironment(edition, dataDir) {
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });

  killPort(edition.apiPort);
  killPort(edition.uiPort);
  await sleep(600);

  console.log(`Starting demo environment: ${edition.productName}`);

  const backend = spawnProc(
    'backend',
    'node',
    ['server.js'],
    {
      PORT: String(edition.apiPort),
      POS_DATA_DIR: dataDir,
      SHOP_TYPE: edition.shopType,
      DB_PROVIDER: 'sqlite',
      NODE_ENV: 'development',
    },
    path.join(root, 'backend')
  );

  await waitForHealth(edition.apiPort);
  const session = await setupEdition(edition);
  await seedDemoData(edition, session.token);

  const vite = spawnProc(
    'vite',
    'npx',
    ['vite', '--port', String(edition.uiPort), '--strictPort'],
    {
      SHOP_TYPE: edition.shopType,
      VITE_SHOP_TYPE: edition.shopType,
      VITE_API_PROXY_TARGET: `http://127.0.0.1:${edition.apiPort}`,
      NODE_ENV: 'development',
    }
  );

  await waitForUi(edition.uiPort);

  return {
    session,
    uiBase: `http://127.0.0.1:${edition.uiPort}`,
    stop: () => {
      killProc(vite, 'vite');
      killProc(backend, 'backend');
    },
  };
}

export async function injectSession(page, uiBase, session) {
  await page.goto(`${uiBase}/auth`, { waitUntil: 'networkidle', timeout: 90000 });
  await page.evaluate(
    ({ session: s }) => {
      const user = {
        id: s.user.id,
        email: s.user.email,
        fullName: s.user.fullName,
        avatarUrl: s.user.avatarUrl ?? null,
        role: s.user.role,
        permissions: s.user.permissions ?? null,
        token: s.token,
        loginAt: s.loginAt || undefined,
      };
      localStorage.setItem('pos_auth_user', JSON.stringify(user));
    },
    { session }
  );
}

export function posSearchSelector() {
  return 'input[placeholder*="Search" i], input[placeholder*="scan" i], input[placeholder*="Item" i], input[placeholder*="medicine" i]';
}
