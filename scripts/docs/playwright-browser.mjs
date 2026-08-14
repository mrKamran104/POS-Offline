/**
 * Shared Playwright Chromium launcher for docs screenshots & promo videos.
 *
 * Preference order:
 *   1. PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH / CHROME_PATH
 *   2. Installed Google Chrome (`channel: 'chrome'`) when present
 *   3. Playwright bundled Chromium
 */
import fs from 'node:fs';
import { chromium } from 'playwright';

/** Shared capture size for Word screenshots and promo video (1080p). */
const DEFAULT_VIEWPORT = { width: 1920, height: 1080 };

function resolveExecutablePath() {
  for (const key of ['PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH', 'CHROME_PATH']) {
    const value = process.env[key];
    if (value && fs.existsSync(value)) return value;
  }
  return undefined;
}

function systemChromeAvailable() {
  if (process.platform === 'darwin') {
    return fs.existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  }
  if (process.platform === 'win32') {
    const candidates = [
      process.env.PROGRAMFILES && `${process.env.PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe`,
      process.env['PROGRAMFILES(X86)'] &&
        `${process.env['PROGRAMFILES(X86)']}\\Google\\Chrome\\Application\\chrome.exe`,
      process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
    ].filter(Boolean);
    return candidates.some((p) => fs.existsSync(p));
  }
  return fs.existsSync('/usr/bin/google-chrome') || fs.existsSync('/usr/bin/google-chrome-stable');
}

/**
 * @param {{ headless?: boolean, viewport?: { width: number, height: number } }} [opts]
 * @returns {Promise<{ browser: import('playwright').Browser, context: import('playwright').BrowserContext, page: import('playwright').Page }>}
 */
export async function launchDocsBrowser(opts = {}) {
  const executablePath = resolveExecutablePath();
  const launchOpts = {
    headless: opts.headless !== false,
  };
  if (executablePath) {
    launchOpts.executablePath = executablePath;
  } else if (systemChromeAvailable()) {
    launchOpts.channel = 'chrome';
  }

  const browser = await chromium.launch(launchOpts);
  const context = await browser.newContext({
    viewport: opts.viewport || DEFAULT_VIEWPORT,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  page.setDefaultNavigationTimeout(90_000);
  return { browser, context, page };
}
