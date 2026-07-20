/**
 * Silent thermal HTML print via hidden BrowserWindow (skips Windows print dialog).
 */
const { BrowserWindow } = require('electron');

/**
 * @param {{ html: string, deviceName?: string, silent?: boolean }} opts
 * @returns {Promise<{ ok: boolean, error?: string }>}
 */
function printHtmlSilent(opts) {
  const html = opts?.html || '';
  const deviceName = opts?.deviceName ? String(opts.deviceName).trim() : '';
  const silent = opts?.silent !== false;

  return new Promise((resolve) => {
    if (!html) {
      resolve({ ok: false, error: 'Empty print document' });
      return;
    }

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      try {
        if (win && !win.isDestroyed()) win.destroy();
      } catch {
        /* ignore */
      }
      resolve(result);
    };

    const win = new BrowserWindow({
      show: false,
      width: 400,
      height: 600,
      webPreferences: {
        sandbox: true,
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    const timeout = setTimeout(() => {
      finish({ ok: false, error: 'Print timed out' });
    }, 30000);

    win.webContents.on('did-fail-load', (_e, code, desc) => {
      clearTimeout(timeout);
      finish({ ok: false, error: desc || `Load failed (${code})` });
    });

    const dataUrl = `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
    win
      .loadURL(dataUrl)
      .then(() => new Promise((r) => setTimeout(r, 350)))
      .then(
        () =>
          new Promise((printResolve) => {
            const printOpts = {
              silent,
              printBackground: true,
              margins: { marginType: 'none' },
            };
            if (deviceName) printOpts.deviceName = deviceName;

            // Electron callback form (widely supported)
            win.webContents.print(printOpts, (success, failureReason) => {
              printResolve({ success, failureReason });
            });
          })
      )
      .then(({ success, failureReason }) => {
        clearTimeout(timeout);
        if (success) finish({ ok: true });
        else finish({ ok: false, error: failureReason || 'Print failed' });
      })
      .catch((e) => {
        clearTimeout(timeout);
        finish({ ok: false, error: e.message || String(e) });
      });
  });
}

/**
 * @returns {Promise<{ name: string, displayName: string, isDefault: boolean }[]>}
 */
async function listPrinters() {
  // Prefer main window webContents if available; else temporary window
  const { BrowserWindow: BW } = require('electron');
  const existing = BW.getAllWindows().find((w) => !w.isDestroyed());
  if (existing) {
    const list = await existing.webContents.getPrintersAsync();
    return (list || []).map((p) => ({
      name: p.name,
      displayName: p.displayName || p.name,
      isDefault: Boolean(p.isDefault),
    }));
  }
  const win = new BW({ show: false, webPreferences: { sandbox: true } });
  try {
    await win.loadURL('about:blank');
    const list = await win.webContents.getPrintersAsync();
    return (list || []).map((p) => ({
      name: p.name,
      displayName: p.displayName || p.name,
      isDefault: Boolean(p.isDefault),
    }));
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

module.exports = { printHtmlSilent, listPrinters };
