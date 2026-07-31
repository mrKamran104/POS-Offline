/**
 * Capture documentation screenshots for Payilo Retail & Payilo Pharmacy.
 * Isolated temp DB + sample demo data (products, customers, suppliers, purchases).
 *
 * Usage: node scripts/capture-doc-screenshots.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import puppeteer from 'puppeteer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const assetsRoot = path.join(root, 'docs/customer/assets');

const DOC_EMAIL = 'docs@payilo.local';
const DOC_PASSWORD = 'docs123456';

const EDITIONS = [
  {
    id: 'pharmacy',
    shopType: 'pharmacy',
    productName: 'Payilo Pharmacy',
    uiPort: 8095,
    apiPort: 3015,
    pages: [
      { name: 'login', path: '/auth', auth: false },
      { name: 'pos', path: '/pos', auth: true, prep: 'posSearch' },
      { name: 'products', path: '/products', auth: true },
      { name: 'customers', path: '/customers', auth: true },
      { name: 'suppliers', path: '/suppliers', auth: true },
      { name: 'purchases', path: '/purchases', auth: true },
      { name: 'invoice-setup', path: '/templates', auth: true },
      { name: 'settings', path: '/settings', auth: true },
      { name: 'sales', path: '/sales', auth: true },
      { name: 'stock-report', path: '/stock-report', auth: true },
      { name: 'expenses', path: '/expenses', auth: true },
      { name: 'about', path: '/about', auth: true },
    ],
  },
  {
    id: 'retail',
    shopType: 'general',
    productName: 'Payilo Retail',
    uiPort: 8096,
    apiPort: 3016,
    pages: [
      { name: 'login', path: '/auth', auth: false },
      { name: 'pos', path: '/pos', auth: true, prep: 'posSearch' },
      { name: 'products', path: '/products', auth: true },
      { name: 'customers', path: '/customers', auth: true },
      { name: 'suppliers', path: '/suppliers', auth: true },
      { name: 'purchases', path: '/purchases', auth: true },
      { name: 'invoice-setup', path: '/templates', auth: true },
      { name: 'settings', path: '/settings', auth: true },
      { name: 'sales', path: '/sales', auth: true },
      { name: 'stock-report', path: '/stock-report', auth: true },
      { name: 'expenses', path: '/expenses', auth: true },
      { name: 'about', path: '/about', auth: true },
    ],
  },
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function spawnProc(label, command, args, env, cwd = root) {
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

async function waitForHealth(port, attempts = 60) {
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

async function waitForUi(port, attempts = 60) {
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

function killProc(child, label) {
  if (!child || child.killed) return;
  try {
    child.kill('SIGTERM');
  } catch {
    /* ignore */
  }
  console.log(`Stopped ${label}`);
}

async function api(port, token, method, pathName, body) {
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

async function setupEdition(edition) {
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
      sellingPrice: 120,
      costPrice: 95,
      stock: 48,
      batchNo: 'PN26A01',
      expiryDate: '2027-06',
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
      sellingPrice: 380,
      costPrice: 310,
      stock: 24,
      batchNo: 'AG26B12',
      expiryDate: '2027-11',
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
      sellingPrice: 45,
      costPrice: 32,
      stock: 60,
      batchNo: 'DS26C03',
      expiryDate: '2028-01',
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
      sellingPrice: 95,
      costPrice: 70,
      stock: 30,
      batchNo: 'FL26D08',
      expiryDate: '2027-09',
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
      category: 'Dairy',
    },
  ];
}

async function seedDemoData(edition, token) {
  await enableAllModules(edition, token);

  const products =
    edition.id === 'pharmacy' ? pharmacyProducts() : retailProducts();
  const createdProducts = [];
  for (const product of products) {
    const row = await api(edition.apiPort, token, 'POST', '/api/products', product);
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
    {
      name: 'Ali Traders',
      phone: '03128889900',
      email: 'ali@traders.pk',
      address: 'Hall Road',
      openingBalance: 12000,
      notes: 'Wholesale account',
    },
  ];
  for (const c of customers) {
    await api(edition.apiPort, token, 'POST', '/api/customers', c);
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
    const row = await api(edition.apiPort, token, 'POST', '/api/suppliers', s);
    createdSuppliers.push(row);
  }

  // One sample purchase so Purchases list is not empty
  const firstProduct = createdProducts[0];
  const firstSupplier = createdSuppliers[0];
  if (firstProduct?.id && firstSupplier?.id) {
    const trade =
      Number(firstProduct.costPrice ?? firstProduct.cost_price) ||
      Number(firstProduct.sellingPrice ?? firstProduct.selling_price) * 0.8 ||
      100;
    const purchaseBody = {
      supplierId: firstSupplier.id,
      items: [
        {
          productId: firstProduct.id,
          productName: firstProduct.name,
          quantity: 10,
          receivedQty: 10,
          tradePrice: trade,
          ...(edition.id === 'pharmacy'
            ? {
                batchNo: firstProduct.batchNo || firstProduct.batch_no || 'DOC-BATCH-1',
                expiryDate: (() => {
                  const raw =
                    firstProduct.expiryDate || firstProduct.expiry_date || '2027-12';
                  return /^\d{4}-\d{2}$/.test(String(raw)) ? `${raw}-01` : String(raw);
                })(),
              }
            : {}),
        },
      ],
      discount: 0,
      notes: 'Demo stock-in for documentation',
      paidAmount: 0,
    };
    try {
      await api(edition.apiPort, token, 'POST', '/api/purchases', purchaseBody);
    } catch (err) {
      console.warn(`Purchase seed warning (${edition.id}):`, err.message);
    }
  }

  // One sample sale so Sales list has a row
  try {
    const saleProduct = createdProducts[0];
    if (saleProduct?.id) {
      const price = Number(saleProduct.sellingPrice ?? saleProduct.selling_price) || 100;
      const cost = Number(saleProduct.costPrice ?? saleProduct.cost_price) || 80;
      const qty = 2;
      const subtotal = Math.round(price * qty * 100) / 100;
      await api(edition.apiPort, token, 'POST', '/api/invoices', {
        customerName: 'Walk-in Customer',
        items: [
          {
            productId: saleProduct.id,
            productName: saleProduct.name,
            quantity: qty,
            sellingPrice: price,
            costPrice: cost,
            total: subtotal,
            ...(edition.id === 'pharmacy'
              ? {
                  saleUnit: 'strip',
                  unitsPerPack:
                    Number(saleProduct.unitsPerPack ?? saleProduct.units_per_pack) || 10,
                }
              : {}),
          },
        ],
        subtotal,
        discount: 0,
        tax: 0,
        total: subtotal,
        profit: Math.round((price - cost) * qty * 100) / 100,
        paymentMethod: 'cash',
        cashAmount: subtotal,
        salesman: 'Documentation Admin',
      });
    }
  } catch (err) {
    console.warn(`Sale seed warning (${edition.id}):`, err.message);
  }

  // Sample expense so Expenses page is not empty
  try {
    await api(edition.apiPort, token, 'POST', '/api/expenses', {
      category: 'rent',
      description: 'Shop rent — demo',
      amount: 25000,
      method: 'cash',
      notes: 'Documentation sample',
    });
    await api(edition.apiPort, token, 'POST', '/api/expenses', {
      category: 'utilities',
      description: 'Electricity bill',
      amount: 8500,
      method: 'bank',
    });
  } catch (err) {
    console.warn(`Expense seed warning (${edition.id}):`, err.message);
  }

  console.log(
    `  Seeded ${createdProducts.length} products, ${customers.length} customers, ${createdSuppliers.length} suppliers`
  );
}

async function captureEdition(edition) {
  const outDir = path.join(assetsRoot, edition.id);
  const dataDir = path.join(outDir, '.capture-data');
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });

  console.log(`\n=== Capturing ${edition.productName} ===`);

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

  const browser = await puppeteer.launch({
    headless: true,
    defaultViewport: { width: 1366, height: 900 },
  });

  try {
    const page = await browser.newPage();
    let authed = false;

    for (const shot of edition.pages) {
      const url = `http://127.0.0.1:${edition.uiPort}${shot.path}`;

      if (shot.auth && !authed) {
        await page.goto(`http://127.0.0.1:${edition.uiPort}/auth`, {
          waitUntil: 'networkidle2',
          timeout: 60000,
        });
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
        authed = true;
      }

      await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
      await sleep(1200);

      if (shot.prep === 'posSearch') {
        const term = edition.id === 'pharmacy' ? 'Panadol' : 'Rice';
        const search = await page.$(
          'input[placeholder*="Search" i], input[placeholder*="scan" i], input[placeholder*="Item" i]'
        );
        if (search) {
          await search.click({ clickCount: 3 });
          await search.type(term, { delay: 25 });
          await sleep(900);
        }
      }

      const file = path.join(outDir, `${shot.name}.png`);
      await page.screenshot({ path: file, fullPage: false });
      console.log(`  ✓ ${shot.name} → ${path.relative(root, file)}`);
    }
  } finally {
    await browser.close();
    killProc(vite, 'vite');
    killProc(backend, 'backend');
  }
}

async function main() {
  fs.mkdirSync(assetsRoot, { recursive: true });
  for (const edition of EDITIONS) {
    await captureEdition(edition);
  }
  console.log('\nDone. Screenshots saved under docs/customer/assets/{retail,pharmacy}/');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
