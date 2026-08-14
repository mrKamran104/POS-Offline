/**
 * Shared Playwright helpers for Pharmacy / Retail promo scenarios.
 */
import { moveCursor, moveCursorToLocator } from './promo-recorder.mjs';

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

export async function ensurePosWithItem(page, ctx, searchTerm) {
  if (ctx._posCartReady) return;
  await go(page, ctx, '/pos', 750);
  const search = page.locator(ctx.posSearchSelector()).first();
  await search.waitFor({ state: 'visible', timeout: 15000 });
  await moveCursorToLocator(page, ctx, search, 18);
  await search.click({ clickCount: 3 });
  await moveCursorToLocator(page, ctx, search, 6);
  await search.pressSequentially(searchTerm, { delay: 82 });
  await page.keyboard.press('Enter');
  await ctx.sleep(1600);
  ctx._posCartReady = true;
}

export async function pressKeyWithCursor(page, ctx, key) {
  await moveCursor(ctx, page, ctx.cursor.x + 38, ctx.cursor.y + 62, 14);
  await page.keyboard.press(key);
}
