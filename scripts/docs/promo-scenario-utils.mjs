/**
 * Shared Playwright helpers for Pharmacy / Retail promo scenarios.
 */
import { DOC_BILL_PIN, DOC_EMAIL, DOC_PASSWORD } from './docs-demo-env.mjs';
import { moveCursor, moveCursorToLocator } from './promo-recorder.mjs';

export async function typeInField(page, ctx, locator, text, delay = 72) {
  await locator.waitFor({ state: 'visible', timeout: 15000 });
  await moveCursorToLocator(page, ctx, locator, 16);
  await locator.click({ clickCount: 3 });
  await locator.pressSequentially(text, { delay });
}

export async function openLogin(page, ctx) {
  await go(page, ctx, '/auth', 400);
  await page.locator('#email').first().waitFor({ state: 'visible', timeout: 20000 });
}

export async function loginDemoUser(page, ctx) {
  if (ctx._loggedIn) return;
  const email = page.locator('#email').first();
  const password = page.locator('#password').first();
  await typeInField(page, ctx, email, DOC_EMAIL, 85);
  await ctx.sleep(400);
  await typeInField(page, ctx, password, DOC_PASSWORD, 95);
  await ctx.sleep(500);
  const submit = page.locator('form button[type="submit"]').first();
  await moveCursorToLocator(page, ctx, submit, 14);
  await submit.click();
  await page.waitForURL((url) => !String(url).includes('/auth'), { timeout: 20000 });
  await ctx.sleep(700);
  ctx._loggedIn = true;
  ctx.markAuthed?.();
}

export async function confirmBillPin(page, ctx) {
  const pin = page.locator('#cashier-confirm-pin').first();
  await pin.waitFor({ state: 'visible', timeout: 12000 });
  await page.waitForFunction(() => {
    const el = document.getElementById('cashier-confirm-username');
    const name = el && 'value' in el ? String(el.value || '').trim() : '';
    return name.length > 0 && name !== 'Loading…';
  }, { timeout: 10000 });
  await ctx.sleep(800);
  await typeInField(page, ctx, pin, DOC_BILL_PIN, 110);
  await ctx.sleep(700);
  const confirm = page.getByRole('button', { name: /confirm & save/i }).first();
  await moveCursorToLocator(page, ctx, confirm, 12);
  await confirm.click();
  await pin.waitFor({ state: 'hidden', timeout: 12000 }).catch(() => {});
  await ctx.sleep(900);
}

export async function go(page, ctx, route, waitMs = 1200) {
  const target = `${ctx.uiBase}${route}`;
  let already = false;
  try {
    const cur = new URL(page.url());
    const dest = new URL(target);
    already =
      cur.origin === dest.origin &&
      cur.pathname.replace(/\/$/, '') === dest.pathname.replace(/\/$/, '');
  } catch {
    already = false;
  }
  if (!already) {
    await page.goto(target, { waitUntil: 'networkidle', timeout: 90000 });
  }
  await moveCursor(ctx, page, ctx.cursor.x + 40, ctx.cursor.y + 22, 14);
  await ctx.sleep(Math.min(waitMs, 550));
  await moveCursor(ctx, page, ctx.cursor.x - 18, ctx.cursor.y + 12, 10);
  await ctx.sleep(Math.max(0, waitMs - 550));
}

export async function openPos(page, ctx) {
  await ctx.ensureAuth(page);
  await go(page, ctx, '/pos', 450);
  await page.locator(ctx.posSearchSelector()).first().waitFor({ state: 'visible', timeout: 15000 });
}

export async function addPosDemoItem(page, ctx, searchTerm) {
  if (ctx._posCartReady) return;
  const search = page.locator(ctx.posSearchSelector()).first();
  await search.waitFor({ state: 'visible', timeout: 15000 });
  await moveCursorToLocator(page, ctx, search, 18);
  await search.click({ clickCount: 3 });
  await moveCursorToLocator(page, ctx, search, 6);
  await search.pressSequentially(searchTerm, { delay: 100 });
  await page.keyboard.press('Enter');
  await ctx.sleep(1200);
  ctx._posCartReady = true;
}

/** @deprecated Pack/Loose toggle removed — POS sells pieces only. Kept as no-op for old callers. */
export async function switchCartLineToPack(_page, _ctx) {
  return;
}

export async function clickRowWithText(page, ctx, text) {
  const row = page.locator('tr.cursor-pointer').filter({ hasText: text }).first();
  await row.waitFor({ state: 'visible', timeout: 12000 });
  await moveCursorToLocator(page, ctx, row, 16);
  await row.click();
  await ctx.sleep(1200);
}

export async function clickFirstDataRow(page, ctx) {
  const row = page.locator('tr.cursor-pointer').first();
  await row.waitFor({ state: 'visible', timeout: 15000 });
  await moveCursorToLocator(page, ctx, row, 16);
  await row.click();
  await ctx.sleep(1200);
}

export async function switchInvoiceSetupTabs(page, ctx) {
  const a4 = page.getByRole('tab', { name: /a4 invoice/i }).first();
  await a4.waitFor({ state: 'visible', timeout: 8000 });
  await moveCursorToLocator(page, ctx, a4, 14);
  await a4.click();
  await ctx.sleep(1600);
  const receipt = page.getByRole('tab', { name: /^receipt$/i }).first();
  await moveCursorToLocator(page, ctx, receipt, 12);
  await receipt.click();
  await ctx.sleep(700);
}

export async function idleOnPage(page, ctx) {
  await moveCursor(ctx, page, ctx.cursor.x + 36, ctx.cursor.y + 18, 12);
  await ctx.sleep(380);
  await moveCursor(ctx, page, ctx.cursor.x - 16, ctx.cursor.y + 10, 10);
  await ctx.sleep(280);
}

/** Navigate off-camera, then idle on the settled screen while VO plays. */
export function routeScene(id, text, route, waitMs = 450) {
  return {
    id,
    text,
    async prepare(page, ctx) {
      await ctx.ensureAuth(page);
      await go(page, ctx, route, waitMs);
    },
    async run(page, ctx) {
      await idleOnPage(page, ctx);
    },
  };
}

export async function pressKeyWithCursor(page, ctx, key) {
  await moveCursor(ctx, page, ctx.cursor.x + 38, ctx.cursor.y + 62, 14);
  await page.keyboard.press(key);
}

/** Radix Select: open trigger, pick option by visible name. */
export async function pickRadixSelectOption(page, ctx, trigger, optionName) {
  await trigger.waitFor({ state: 'visible', timeout: 12000 });
  await moveCursorToLocator(page, ctx, trigger, 12);
  await trigger.click();
  await ctx.sleep(350);
  const opt = page.getByRole('option', { name: optionName }).first();
  await opt.waitFor({ state: 'visible', timeout: 8000 });
  await moveCursorToLocator(page, ctx, opt, 10);
  await opt.click();
  await ctx.sleep(700);
}

/** AppSelect (react-select, classNamePrefix payilo-select) near a label. */
export async function pickPayiloSelectByLabel(page, ctx, labelText, optionLabel) {
  const block = page.locator('label').filter({ hasText: labelText }).locator('..').first();
  const control = block.locator('.payilo-select__control').first();
  await control.waitFor({ state: 'visible', timeout: 10000 });
  await moveCursorToLocator(page, ctx, control, 12);
  await control.click();
  await ctx.sleep(350);
  const opt = page.locator('.payilo-select__option').filter({ hasText: optionLabel }).first();
  await opt.waitFor({ state: 'visible', timeout: 8000 });
  await moveCursorToLocator(page, ctx, opt, 10);
  await opt.click();
  await ctx.sleep(600);
}

/**
 * Catalog-only product create on Products (how-to demo).
 * @param {{ name?: string, sku?: string, generic?: string, packSize?: string, trade?: string, retail?: string }} [item]
 */
export async function demoAddCatalogProduct(page, ctx, item = {}) {
  const nameText = item.name || 'Demo Vitamin C';
  const skuText = item.sku || 'DEMO-VIT-C';
  const genericText = item.generic || 'Ascorbic Acid';
  const packSize = item.packSize || '10';
  const trade = item.trade || '80';
  const retail = item.retail || '150';

  await ctx.ensureAuth(page);
  await go(page, ctx, '/products', 550);
  const name = page.getByPlaceholder('Item name').first();
  await typeInField(page, ctx, name, nameText, 70);
  await ctx.sleep(300);
  const generic = page.getByPlaceholder('e.g. Paracetamol').first();
  if (await generic.isVisible().catch(() => false)) {
    await typeInField(page, ctx, generic, genericText, 55);
    await ctx.sleep(250);
  }
  const sku = page.getByPlaceholder('CODE-001').first();
  await typeInField(page, ctx, sku, skuText, 55);
  await ctx.sleep(250);
  const pack = page.getByPlaceholder('e.g. 10').first();
  if (await pack.isVisible().catch(() => false)) {
    await typeInField(page, ctx, pack, packSize, 50);
    await ctx.sleep(250);
  }
  const prices = page.locator('input[placeholder="0.00"]');
  const n = await prices.count();
  if (n > 0) {
    const tradeInput = prices.first();
    if (await tradeInput.isVisible().catch(() => false)) {
      await typeInField(page, ctx, tradeInput, trade, 45);
      await ctx.sleep(200);
    }
    if (n > 1) {
      await typeInField(page, ctx, prices.nth(1), retail, 45);
      await ctx.sleep(200);
    }
  }
  const save = page.getByRole('button', { name: /^Save$/ }).first();
  await moveCursorToLocator(page, ctx, save, 12);
  await save.click();
  await ctx.sleep(1600);
}

/**
 * Stock Adjust — bump on-shelf qty with Opening.
 * Pharmacy may show batch/expiry fields; retail usually does not.
 */
export async function demoStockAdjustOpening(page, ctx, searchTerm = 'Panadol') {
  await ctx.ensureAuth(page);
  await go(page, ctx, '/stock-adjust', 550);
  const search = page.getByPlaceholder(/Search name \/ SKU \/ barcode/i).first();
  await typeInField(page, ctx, search, searchTerm, 80);
  await ctx.sleep(900);
  const hit = page
    .locator('button')
    .filter({ hasText: new RegExp(searchTerm, 'i') })
    .first();
  await hit.waitFor({ state: 'visible', timeout: 12000 });
  await moveCursorToLocator(page, ctx, hit, 12);
  await hit.click();
  await ctx.sleep(900);

  await pickPayiloSelectByLabel(page, ctx, /^Reason$/, 'Opening');

  const qty = page.getByLabel('On shelf').first();
  await qty.waitFor({ state: 'visible', timeout: 8000 });
  const current = Number(await qty.inputValue()) || 0;
  await typeInField(page, ctx, qty, String(current + 10), 55);
  await ctx.sleep(700);

  const expiry = page
    .locator('label')
    .filter({ hasText: /New stock expiry/i })
    .locator('..')
    .locator('input[type="date"]')
    .first();
  if (await expiry.isVisible().catch(() => false)) {
    await moveCursorToLocator(page, ctx, expiry, 10);
    await expiry.fill('2027-12-31');
    await ctx.sleep(400);
  }
  const batch = page.getByPlaceholder('e.g. B-2201').first();
  if (await batch.isVisible().catch(() => false)) {
    await typeInField(page, ctx, batch, 'DEMO-OPEN', 55);
    await ctx.sleep(300);
  }

  const post = page.getByRole('button', { name: /Post Adjustment/i }).first();
  await moveCursorToLocator(page, ctx, post, 12);
  await post.click();
  await ctx.sleep(1800);
}

/**
 * Purchases — open New Purchase, pick supplier, add one line (no save).
 * Shows packs / batch / expiry columns for narration.
 */
export async function demoPurchaseAddLine(page, ctx, searchTerm = 'Augmentin') {
  await ctx.ensureAuth(page);
  await go(page, ctx, '/purchases', 550);
  const neu = page.getByRole('button', { name: /New Purchase/i }).first();
  await moveCursorToLocator(page, ctx, neu, 12);
  await neu.click();
  const dialog = page.getByRole('dialog').first();
  await dialog.waitFor({ state: 'visible', timeout: 12000 });
  await ctx.sleep(500);

  const supplier = dialog.locator('[role="combobox"]').first();
  await supplier.click();
  await ctx.sleep(300);
  const firstOpt = page.getByRole('option').first();
  await firstOpt.waitFor({ state: 'visible', timeout: 8000 });
  await moveCursorToLocator(page, ctx, firstOpt, 10);
  await firstOpt.click();
  await ctx.sleep(500);

  const itemSearch = dialog.getByPlaceholder(/Scan barcode or type/i).first();
  await typeInField(page, ctx, itemSearch, searchTerm, 75);
  await ctx.sleep(800);
  const hit = dialog.locator('button').filter({ hasText: new RegExp(searchTerm, 'i') }).first();
  if (await hit.isVisible().catch(() => false)) {
    await moveCursorToLocator(page, ctx, hit, 12);
    await hit.click();
  } else {
    await page.keyboard.press('Enter');
  }
  await ctx.sleep(1600);
  await moveCursor(ctx, page, ctx.cursor.x + 40, ctx.cursor.y + 80, 14);
  await ctx.sleep(900);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden', timeout: 8000 }).catch(() => {});
  await ctx.sleep(400);
}

/** Sales list → open first bill detail. */
export async function demoOpenFirstSale(page, ctx) {
  await ctx.ensureAuth(page);
  await go(page, ctx, '/sales', 550);
  await clickFirstDataRow(page, ctx);
}

/** Sales → Receipt preview (thermal) and hold for VO. */
export async function demoSalesReprintReceipt(page, ctx) {
  await ctx.ensureAuth(page);
  await go(page, ctx, '/sales', 550);
  await clickFirstDataRow(page, ctx);
  const receiptBtn = page.getByRole('button', { name: /^Receipt$/ }).first();
  await receiptBtn.waitFor({ state: 'visible', timeout: 12000 });
  await moveCursorToLocator(page, ctx, receiptBtn, 12);
  await receiptBtn.click();
  await page.getByText(/Receipt\s+/i).first().waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  await page.locator('iframe, [title*="Thermal"], [title*="receipt" i]').first().waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
  await ctx.sleep(3200);
  await page.keyboard.press('Escape');
  await ctx.sleep(600);
}

/**
 * Stock Report — switch inventory filters.
 * Pharmacy: Short stock → Expiring soon. Retail: Short stock → Out of stock.
 * @param {'pharmacy' | 'retail'} [edition]
 */
export async function demoStockReportFilters(page, ctx, edition = 'pharmacy') {
  await ctx.ensureAuth(page);
  await go(page, ctx, '/stock-report', 600);
  const reportTrigger = page.locator('aside').locator('[role="combobox"]').first();
  await pickRadixSelectOption(page, ctx, reportTrigger, 'Short stock');
  await ctx.sleep(900);
  const second =
    edition === 'retail' ? 'Out of stock' : 'Expiring soon';
  await pickRadixSelectOption(page, ctx, reportTrigger, second);
  await ctx.sleep(1100);
  await idleOnPage(page, ctx);
}

/** Sales Report — period + Item History report type. */
export async function demoSalesReportFilters(page, ctx) {
  await ctx.ensureAuth(page);
  await go(page, ctx, '/sales-report', 600);
  const period = page.getByLabel('Period').first();
  await pickRadixSelectOption(page, ctx, period, 'Last 7 Days');
  await ctx.sleep(800);
  const reportTrigger = page.locator('aside').locator('[role="combobox"]').first();
  await pickRadixSelectOption(page, ctx, reportTrigger, 'Item History');
  await ctx.sleep(1000);
  await pickRadixSelectOption(page, ctx, period, 'This Month');
  await ctx.sleep(900);
  await idleOnPage(page, ctx);
}
