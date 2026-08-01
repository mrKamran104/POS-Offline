/**
 * Shared Puppeteer helpers for Pharmacy / Retail promo scenarios.
 */

export async function go(page, ctx, route, waitMs = 1200) {
  await page.goto(`${ctx.uiBase}${route}`, { waitUntil: 'networkidle2', timeout: 90000 });
  await ctx.sleep(waitMs);
}

export async function ensurePosWithItem(page, ctx, searchTerm) {
  if (ctx._posCartReady) return;
  await go(page, ctx, '/pos', 900);
  const search = await page.$(ctx.posSearchSelector());
  if (!search) throw new Error('POS search input not found');
  await search.click({ clickCount: 3 });
  await search.type(searchTerm, { delay: 60 });
  await page.keyboard.press('Enter');
  await ctx.sleep(1400);
  ctx._posCartReady = true;
}
