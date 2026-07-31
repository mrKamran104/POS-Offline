const { app, BrowserWindow, Menu, ipcMain, shell, dialog, powerMonitor, net } =
  require('electron');
const path = require('path');
const fs = require('fs');
const { fork } = require('child_process');
const http = require('http');
const { loadLicenseEnv } = require('./loadEnv.cjs');
const {
  getEditionProductName,
  getEditionWindowTitle,
  readBuiltEdition,
  normalizeEdition,
} = require('./editionBrand.cjs');

const IS_DEV = !app.isPackaged;

/**
 * Resolve edition before touching userData — package.json productName is the
 * pharmacy default, so without setPath both editions would share one folder.
 */
function resolveEditionId() {
  const metaPath = path.join(
    IS_DEV ? path.join(__dirname, '..', 'backend') : path.join(process.resourcesPath || __dirname, 'backend'),
    'build-metadata.json'
  );
  if (!IS_DEV) return readBuiltEdition(metaPath);
  const fromEnv = process.env.SHOP_TYPE;
  if (fromEnv != null && String(fromEnv).trim() !== '') {
    return normalizeEdition(fromEnv);
  }
  // Load project .env early so SHOP_TYPE is visible before setPath.
  loadLicenseEnv({ packaged: false });
  if (process.env.SHOP_TYPE != null && String(process.env.SHOP_TYPE).trim() !== '') {
    return normalizeEdition(process.env.SHOP_TYPE);
  }
  return readBuiltEdition(metaPath);
}

const EDITION_ID = resolveEditionId();
const PRODUCT_NAME = getEditionProductName(EDITION_ID);
const WINDOW_TITLE = getEditionWindowTitle(EDITION_ID);

// Must run before any app.getPath('userData') — separate Pharmacy vs Retail data.
app.setName(PRODUCT_NAME);
app.setPath('userData', path.join(app.getPath('appData'), PRODUCT_NAME));

loadLicenseEnv({
  userDataDir: app.getPath('userData'),
  resourcesPath: app.isPackaged ? process.resourcesPath : undefined,
  packaged: app.isPackaged,
});
// Keep process.env.SHOP_TYPE aligned with the edition that owns this data folder.
process.env.SHOP_TYPE = EDITION_ID;

const license = require('./license/index.cjs');
license.config.setPackaged(app.isPackaged);

// Dev must match vite.config.ts proxy (3001). Ignore stray PORT=4000 from the shell —
// that breaks login when Electron loads http://localhost:8080 and /api is proxied.
const BACKEND_PORT =
  process.env.POS_BACKEND_PORT || (IS_DEV ? '3001' : process.env.PORT || '3001');
const APP_VERSION = app.getVersion();

let mainWindow = null;
let backendProcess = null;
let autoUpdater = null;

function getUserDataDir() {
  return app.getPath('userData');
}

function broadcastLicenseStatus(status) {
  if (!status || !mainWindow || mainWindow.isDestroyed()) return;
  try {
    mainWindow.webContents.send('license-status', status);
  } catch {
    /* ignore */
  }
}

/** Extra online check on resume/focus/network — rate-limited inside license module. */
async function runOpportunisticLicenseCheck(force = false) {
  if (typeof net.isOnline === 'function' && !net.isOnline()) return null;
  try {
    return await license.tryOpportunisticValidate(getUserDataDir(), { force });
  } catch {
    return null;
  }
}

/** Dev: project folder. Production: Contents/Resources (outside app.asar). */
function getBackendPaths() {
  if (IS_DEV) {
    const projectRoot = path.join(__dirname, '..');
    return {
      backendDir: path.join(projectRoot, 'backend'),
      serverEntry: path.join(projectRoot, 'backend', 'server.js'),
      distDir: path.join(projectRoot, 'dist'),
    };
  }

  const resourcesPath = process.resourcesPath;
  return {
    backendDir: path.join(resourcesPath, 'backend'),
    serverEntry: path.join(resourcesPath, 'backend', 'server.js'),
    distDir: path.join(resourcesPath, 'dist'),
  };
}

function startBackend() {
  return new Promise((resolve, reject) => {
    const userData = getUserDataDir();
    const { backendDir, serverEntry, distDir } = getBackendPaths();

    if (!fs.existsSync(serverEntry)) {
      reject(
        new Error(
          `Backend server not found at:\n${serverEntry}\n\nRebuild the app or reinstall ${PRODUCT_NAME}.`
        )
      );
      return;
    }

    if (!IS_DEV && !fs.existsSync(distDir)) {
      reject(
        new Error(
          `Frontend build not found at:\n${distDir}\n\nRun "npm run build" before "npm run electron:build".`
        )
      );
      return;
    }

    const backendEnv = {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      POS_DATA_DIR: userData,
      PORT: String(BACKEND_PORT),
      APP_VERSION,
      IS_DESKTOP: '1',
      DIST_PATH: distDir,
      ELECTRON_IS_PACKAGED: app.isPackaged ? '1' : '0',
      SHOP_TYPE: EDITION_ID,
      LICENSE_APP_PEPPER: process.env.LICENSE_APP_PEPPER || license.config.appPepper,
    };
    // Packaged builds must never inherit a skip flag into the backend child
    if (app.isPackaged) {
      delete backendEnv.LICENSE_SKIP;
    }

    // fork + execPath works reliably in packaged .app (avoids spawn ENOTDIR)
    backendProcess = fork(serverEntry, [], {
      cwd: backendDir,
      env: backendEnv,
      execPath: process.execPath,
      stdio: IS_DEV ? 'inherit' : 'pipe',
    });

    backendProcess.on('error', reject);

    if (!IS_DEV && backendProcess.stdout) {
      backendProcess.stdout.on('data', (d) => console.log(`[backend] ${d}`));
    }
    if (!IS_DEV && backendProcess.stderr) {
      backendProcess.stderr.on('data', (d) => console.error(`[backend] ${d}`));
    }

    backendProcess.on('exit', (code, signal) => {
      if (code !== null && code !== 0) {
        console.error(`Backend exited (code=${code}, signal=${signal})`);
        if (mainWindow) {
          dialog.showErrorBox(
            `${PRODUCT_NAME} — Server stopped`,
            `The database server exited unexpectedly (code ${code}).\n\nYour data is saved in:\n${userData}`
          );
        }
      }
    });

    waitForHealth(80, 500).then(resolve).catch((err) => {
      reject(
        new Error(
          `${err.message}\n\nPaths:\n  Backend: ${serverEntry}\n  Data: ${path.join(userData, 'pos.db')}`
        )
      );
    });
  });
}

function waitForHealth(maxAttempts, delayMs) {
  return new Promise((resolve, reject) => {
    let attempts = 0;

    const check = () => {
      const req = http.get(`http://127.0.0.1:${BACKEND_PORT}/api/health`, (res) => {
        if (res.statusCode === 200) {
          resolve();
        } else {
          retry();
        }
      });
      req.on('error', retry);
      req.setTimeout(2000, () => {
        req.destroy();
        retry();
      });
    };

    const retry = () => {
      attempts += 1;
      if (attempts >= maxAttempts) {
        reject(new Error('Backend failed to start within timeout'));
        return;
      }
      setTimeout(check, delayMs);
    };

    check();
  });
}

function stopBackend() {
  return new Promise((resolve) => {
    if (!backendProcess) {
      resolve();
      return;
    }
    const proc = backendProcess;
    backendProcess = null;
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    proc.once('exit', done);
    try {
      proc.kill('SIGTERM');
    } catch {
      done();
      return;
    }
    setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
      done();
    }, 2500);
  });
}

function getAppIconPath() {
  const candidates = [
    path.join(__dirname, '..', 'build', 'icon.png'),
    path.join(__dirname, '..', 'public', 'favicon.ico'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function createWindow() {
  const preloadPath = path.join(__dirname, 'preload.cjs');
  const iconPath = getAppIconPath();

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    title: WINDOW_TITLE,
    show: false,
    autoHideMenuBar: true,
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      // Packaged: no DevTools affordances. Dev still opens tools below.
      devTools: IS_DEV,
    },
  });

  const url = IS_DEV
    ? 'http://localhost:8080'
    : `http://127.0.0.1:${BACKEND_PORT}`;

  mainWindow.loadURL(url);

  // Allow renderer window.open (print / external) — never treat as blocked.
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'allow' }));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  if (IS_DEV) {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    hardenPackagedWindow(mainWindow);
  }

  mainWindow.on('focus', () => {
    void runOpportunisticLicenseCheck(false);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

/** Block common DevTools shortcuts and force-close tools if opened in release builds. */
function hardenPackagedWindow(win) {
  win.webContents.on('before-input-event', (event, input) => {
    const key = String(input.key || '').toLowerCase();
    const openDevtools =
      key === 'f12' ||
      ((input.control || input.meta) && input.shift && (key === 'i' || key === 'j' || key === 'c')) ||
      (input.meta && input.alt && key === 'i');
    if (openDevtools) {
      event.preventDefault();
    }
  });
  win.webContents.on('devtools-opened', () => {
    try {
      win.webContents.closeDevTools();
    } catch {
      // ignore
    }
  });
}

function setupAutoUpdater() {
  if (IS_DEV) return;

  try {
    const { autoUpdater: updater } = require('electron-updater');
    autoUpdater = updater;
    autoUpdater.autoDownload = false;

    autoUpdater.on('update-available', (info) => {
      if (mainWindow) {
        mainWindow.webContents.send('update-status', {
          status: 'available',
          version: info.version,
        });
      }
    });

    autoUpdater.on('update-not-available', () => {
      if (mainWindow) {
        mainWindow.webContents.send('update-status', { status: 'not-available' });
      }
    });

    autoUpdater.on('error', (err) => {
      if (mainWindow) {
        mainWindow.webContents.send('update-status', {
          status: 'error',
          message: err.message,
        });
      }
    });

    autoUpdater.on('download-progress', (p) => {
      if (mainWindow) {
        mainWindow.webContents.send('update-status', {
          status: 'downloading',
          percent: p.percent,
        });
      }
    });

    autoUpdater.on('update-downloaded', () => {
      if (mainWindow) {
        mainWindow.webContents.send('update-status', { status: 'downloaded' });
      }
    });

    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 8000);
  } catch (e) {
    console.warn('Auto-updater not configured:', e.message);
  }
}

ipcMain.handle('get-app-info', async () => {
  return new Promise((resolve) => {
    http
      .get(`http://127.0.0.1:${BACKEND_PORT}/api/app/info`, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            resolve({
              ...json,
              electronVersion: process.versions.electron,
              userDataDir: getUserDataDir(),
              dbPath: path.join(getUserDataDir(), 'pos.db'),
              platform: process.platform,
            });
          } catch {
            resolve({
              appVersion: APP_VERSION,
              isDesktop: true,
              userDataDir: getUserDataDir(),
              dbPath: path.join(getUserDataDir(), 'pos.db'),
              platform: process.platform,
            });
          }
        });
      })
      .on('error', () =>
        resolve({
          appVersion: APP_VERSION,
          isDesktop: true,
          userDataDir: getUserDataDir(),
          dbPath: path.join(getUserDataDir(), 'pos.db'),
          platform: process.platform,
        })
      );
  });
});

ipcMain.handle('check-for-updates', async () => {
  if (IS_DEV || !autoUpdater) {
    return { status: 'dev', message: 'Updates only work in installed desktop app' };
  }
  try {
    const result = await autoUpdater.checkForUpdates();
    const version = result?.updateInfo?.version;
    return { status: 'checking', version, updateInfo: version };
  } catch (e) {
    return { status: 'error', message: e.message };
  }
});

ipcMain.handle('download-update', async () => {
  if (!autoUpdater) return { status: 'unavailable' };
  await autoUpdater.downloadUpdate();
  return { status: 'downloading' };
});

ipcMain.handle('install-update', () => {
  if (!autoUpdater) return { status: 'unavailable' };
  autoUpdater.quitAndInstall();
  return { status: 'installing' };
});

async function assertLicenseAllowsPrivilegedIpc() {
  const status = await license.getLicenseStatus(getUserDataDir());
  if (!license.isLicenseUnlocked(status)) {
    const err = new Error(
      status?.message || 'Activate or validate your license to use this feature.'
    );
    err.code = 'LICENSE_REQUIRED';
    throw err;
  }
  return status;
}

ipcMain.handle('open-data-folder', async () => {
  try {
    await assertLicenseAllowsPrivilegedIpc();
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
  shell.openPath(getUserDataDir());
  return { ok: true };
});

ipcMain.handle('get-license-status', async () => {
  return license.getLicenseStatus(getUserDataDir());
});

ipcMain.handle('get-device-info', async () => {
  return license.getDeviceInfo(getUserDataDir());
});

ipcMain.handle('activate-license', async (_event, licenseKey, deviceLabel) => {
  return license.activateLicense(getUserDataDir(), licenseKey, deviceLabel);
});

ipcMain.handle('validate-license-online', async () => {
  return license.validateLicenseOnline(getUserDataDir());
});

ipcMain.handle('check-license', async () => {
  return license.checkLicenseOnline(getUserDataDir());
});

ipcMain.handle('try-license-online-check', async () => {
  return runOpportunisticLicenseCheck(false);
});

const { printHtmlSilent, listPrinters } = require('./printSilent.cjs');
const { openCashDrawer } = require('./rawPrint.cjs');

ipcMain.handle('list-printers', async () => {
  try {
    await assertLicenseAllowsPrivilegedIpc();
    return await listPrinters();
  } catch (e) {
    console.error('list-printers', e);
    return [];
  }
});

ipcMain.handle('print-html-silent', async (_event, opts) => {
  try {
    await assertLicenseAllowsPrivilegedIpc();
    return await printHtmlSilent(opts || {});
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});

ipcMain.handle('open-cash-drawer', async (_event, printerName) => {
  try {
    await assertLicenseAllowsPrivilegedIpc();
    let name = printerName != null ? String(printerName).trim() : '';
    if (!name) {
      const printers = await listPrinters();
      const def = (printers || []).find((p) => p.isDefault) || (printers || [])[0];
      name = def?.name || '';
    }
    return await openCashDrawer(name);
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      // Remove default File / Edit / View / Window / Help menu
      Menu.setApplicationMenu(null);

      // Publish HMAC gate file before backend accepts /api traffic
      await license.getLicenseStatus(getUserDataDir());
      await startBackend();
      createWindow();
      setupAutoUpdater();
      license.startOpportunisticValidation(getUserDataDir, broadcastLicenseStatus);

      powerMonitor.on('resume', () => {
        void runOpportunisticLicenseCheck(false);
      });
      powerMonitor.on('unlock-screen', () => {
        void runOpportunisticLicenseCheck(false);
      });
    } catch (err) {
      console.error(err);
      dialog.showErrorBox(
        `${PRODUCT_NAME} could not start`,
        err.message || String(err)
      );
      app.exit(1);
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      void stopBackend().finally(() => app.quit());
    }
  });

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      try {
        if (!backendProcess) {
          await startBackend();
        }
        createWindow();
      } catch (err) {
        dialog.showErrorBox(`${PRODUCT_NAME} could not start`, err.message || String(err));
      }
    }
  });

  app.on('before-quit', () => {
    license.stopOpportunisticValidation();
    void stopBackend();
  });
}
