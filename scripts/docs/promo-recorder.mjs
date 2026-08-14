/**
 * Live frame capture + synthetic cursor for promo videos.
 */
import fs from 'node:fs';
import path from 'node:path';
import { sleep } from './docs-demo-env.mjs';

export const PROMO_FPS = 24;

const CURSOR_ID = '__promo_cursor__';

export function initPromoCursor(ctx, x = 683, y = 450) {
  ctx.cursor = { x, y };
}

export async function installPromoRecorder(page, startX = 683, startY = 450) {
  await page.addInitScript(
    ({ id, x, y }) => {
      window.__promoCursor = window.__promoCursor || { x, y };

      function ensureCursor() {
        let el = document.getElementById(id);
        if (!el) {
          el = document.createElement('div');
          el.id = id;
          el.style.cssText = [
            'position:fixed',
            'z-index:2147483647',
            'pointer-events:none',
            'width:20px',
            'height:20px',
            'border-radius:50%',
            'background:rgba(15,23,42,0.85)',
            'border:2px solid #fff',
            'box-shadow:0 2px 8px rgba(0,0,0,0.35)',
            'transform:translate(-50%,-50%)',
          ].join(';');
          (document.body || document.documentElement).appendChild(el);
        }
        el.style.left = `${window.__promoCursor.x}px`;
        el.style.top = `${window.__promoCursor.y}px`;
      }

      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ensureCursor, { once: true });
      } else {
        ensureCursor();
      }
    },
    { id: CURSOR_ID, x: startX, y: startY }
  );
}

async function safeEvaluate(page, fn, arg) {
  try {
    await page.evaluate(fn, arg);
  } catch (err) {
    const msg = String(err?.message || err);
    if (!msg.includes('Execution context was destroyed') && !msg.includes('Target closed')) {
      throw err;
    }
    await page.waitForLoadState('domcontentloaded', { timeout: 30000 }).catch(() => {});
    await page.evaluate(fn, arg);
  }
}

export async function setCursorPosition(page, ctx, x, y) {
  ctx.cursor.x = Math.round(x);
  ctx.cursor.y = Math.round(y);
  await safeEvaluate(
    page,
    ({ id, x, y }) => {
      window.__promoCursor = { x, y };
      const el = document.getElementById(id);
      if (el) {
        el.style.left = `${x}px`;
        el.style.top = `${y}px`;
      }
    },
    { id: CURSOR_ID, x: ctx.cursor.x, y: ctx.cursor.y }
  );
}

/** Smooth cursor move with ease-out (natural hand motion). */
export async function moveCursor(ctx, page, x, y, steps = 16) {
  const fromX = ctx.cursor.x;
  const fromY = ctx.cursor.y;
  const n = Math.max(1, steps);
  for (let i = 1; i <= n; i++) {
    const t = 1 - (1 - i / n) ** 3;
    const cx = fromX + (x - fromX) * t;
    const cy = fromY + (y - fromY) * t;
    await setCursorPosition(page, ctx, cx, cy);
    await page.mouse.move(cx, cy).catch(() => {});
    await sleep(14);
  }
}

export async function moveCursorToLocator(page, ctx, locator, steps = 16) {
  const box = await locator.boundingBox();
  if (!box) return;
  await moveCursor(ctx, page, box.x + box.width / 2, box.y + box.height / 2, steps);
}

export async function captureFrameWithCursor(page, ctx, framesDir, index) {
  try {
    await setCursorPosition(page, ctx, ctx.cursor.x, ctx.cursor.y);
  } catch {
    // Navigation may briefly block cursor updates; still capture the frame.
  }
  const file = path.join(framesDir, `frame_${String(index).padStart(5, '0')}.png`);
  await page.screenshot({ path: file, fullPage: false, type: 'png' });
}

export async function waitForPaintedPage(page) {
  try {
    await page.waitForFunction(
      () =>
        location.href !== 'about:blank' &&
        document.body &&
        document.body.childElementCount > 0,
      { timeout: 20000 }
    );
  } catch {
    // Still capture — better a late blank than a hung recorder.
  }
}

/**
 * Capture until the *wall-clock* scene length is met (and the UI action finishes).
 * Each frame keeps its real capture duration so 1080p screenshots are not played fast.
 */
export async function recordScene(page, ctx, durationSec, actionFn, framesDir) {
  fs.mkdirSync(framesDir, { recursive: true });
  await waitForPaintedPage(page);

  const frameInterval = 1000 / PROMO_FPS;
  const minMs = Math.max(1, durationSec) * 1000;
  const maxMs = minMs + 25000;
  const start = Date.now();
  const stamps = [];
  let actionDone = false;
  let actionError = null;
  const actionPromise = actionFn()
    .catch((err) => {
      actionError = err;
    })
    .finally(() => {
      actionDone = true;
    });

  let i = 0;
  while (true) {
    const t0 = Date.now();
    stamps.push(t0);
    await captureFrameWithCursor(page, ctx, framesDir, i);
    i += 1;
    const elapsed = Date.now() - start;
    if ((actionDone && elapsed >= minMs) || elapsed >= maxMs) break;
    const wait = frameInterval - (Date.now() - t0);
    if (wait > 0) await sleep(wait);
  }

  await actionPromise;
  if (actionError) throw actionError;

  const end = Math.max(Date.now(), start + minMs);
  fs.writeFileSync(path.join(framesDir, 'timestamps.json'), JSON.stringify({ start, end, stamps }));
  return i;
}
