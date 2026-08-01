/**
 * Capture documentation screenshots for Payilo Retail & Payilo Pharmacy.
 * Isolated temp DB + sample demo data (products, customers, suppliers, purchases).
 *
 * Usage: node scripts/docs/capture-doc-screenshots.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  injectSession,
  killPort,
  killProc,
  posSearchSelector,
  seedDemoData,
  setupEdition,
  sleep,
  spawnProc,
  waitForHealth,
  waitForUi,
} from './docs-demo-env.mjs';
import { launchDocsBrowser } from './playwright-browser.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..', '..');
const assetsRoot = path.join(root, 'docs/customer/assets');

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

async function captureEdition(edition) {
  const outDir = path.join(assetsRoot, edition.id);
  const dataDir = path.join(outDir, '.capture-data');
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });

  console.log(`\n=== Capturing ${edition.productName} ===`);

  // Stale demo backend/vite from a previous run would keep an old DB on this port.
  killPort(edition.apiPort);
  killPort(edition.uiPort);
  await sleep(600);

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

  const { browser, page } = await launchDocsBrowser();

  try {
    let authed = false;

    for (const shot of edition.pages) {
      const url = `http://127.0.0.1:${edition.uiPort}${shot.path}`;

      if (shot.auth && !authed) {
        await injectSession(page, `http://127.0.0.1:${edition.uiPort}`, session);
        authed = true;
      }

      await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
      await sleep(1200);

      if (shot.prep === 'posSearch') {
        const term = edition.id === 'pharmacy' ? 'Panadol' : 'Rice';
        const search = page.locator(posSearchSelector()).first();
        if (await search.count()) {
          await search.click({ clickCount: 3 });
          await search.pressSequentially(term, { delay: 25 });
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
