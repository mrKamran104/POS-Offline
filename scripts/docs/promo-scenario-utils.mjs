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
  await switchCartLineToPack(page, ctx);
}

export async function switchCartLineToPack(page, ctx) {
  const badge = page.locator('td .cursor-pointer').filter({ hasText: /^Loose$/i }).first();
  if ((await badge.count()) === 0) return;
  await moveCursorToLocator(page, ctx, badge, 12);
  await badge.click();
  await ctx.sleep(500);
}

export async function clickRowWithText(page, ctx, text) {
  const row = page.locator('tr.cursor-pointer').filter({ hasText: text }).first();
  await row.waitFor({ state: 'visible', timeout: 12000 });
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
