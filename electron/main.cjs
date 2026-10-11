const { app, BrowserWindow, Menu, ipcMain, shell, dialog, powerMonitor, net, utilityProcess } =
  require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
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

function getOrCreateBackupKey(userDataDir) {
  const keyPath = path.join(userDataDir, '.backup-key');
  try {
    const existing = String(fs.readFileSync(keyPath, 'utf8') || '').trim();
    if (existing.length >= 16) return existing;
  } catch {
    // create below
  }
  const key = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(keyPath, key, { encoding: 'utf8', mode: 0o600 });
  return key;
}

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
const shopBrand = require('./shopBrand.cjs');
const lanConfig = require('./lanConfig.cjs');
license.config.setPackaged(app.isPackaged);

// Dev must match vite.config.ts proxy (3001). Ignore stray PORT=4000 from the shell —
// that breaks login when Electron loads the Vite URL and /api is proxied.
const BACKEND_PORT =
  process.env.POS_BACKEND_PORT || (IS_DEV ? '3001' : process.env.PORT || '3001');
const APP_VERSION = app.getVersion();

let lan = lanConfig.readLanConfig(app.getPath('userData'));

function refreshLan() {
  lan = lanConfig.readLanConfig(getUserDataDir());
  return lan;
}

function isLanClient() {
  return lan.role === 'client' && Boolean(lan.serverUrl);
}

function backendBaseUrl() {
  if (isLanClient()) return String(lan.serverUrl).replace(/\/$/, '');
  const port = Number(lan.port || BACKEND_PORT) || 3001;
  return `http://127.0.0.1:${port}`;
}

let mainWindow = null;
let backendProcess = null;
let autoUpdater = null;
let isQuitting = false;
let backendRestartTimer = null;

/** Prefer 127.0.0.1 — Chromium can resolve localhost to ::1 while Vite listens on IPv4. */
function getDevFrontendUrl() {
  const raw = String(process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:8080').trim();
  try {
    const u = new URL(raw);
    if (u.hostname === 'localhost' || u.hostname === '::1') {
      u.hostname = '127.0.0.1';
    }
    return u.toString().replace(/\/$/, '');
  } catch {
    return 'http://127.0.0.1:8080';
  }
}

/** Wait until an HTTP server accepts connections (any status counts). */
function waitForHttpUrl(url, maxAttempts = 80, delayMs = 250) {
  return new Promise((resolve, reject) => {
    let attempts = 0;

    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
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
        reject(new Error(`Timed out waiting for ${url}`));
        return;
      }
      setTimeout(check, delayMs);
    };

    check();
  });
}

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

/** Keep crash dialogs readable — obfuscated bundles dump megabytes of hex into stderr. */
function summarizeBackendLog(raw) {
  const text = String(raw || '').trim();
  if (!text) return '';
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const useful = lines.filter((l) =>
    /^(error|database|prisma|cannot|enoent|typeerror|referenceerror|syntaxerror|port |server )/i.test(
      l
    ) ||
    /\b(Error:|failed|EADDRINUSE|Dynamic require)\b/i.test(l)
  );
  const picked = (useful.length ? useful : lines.slice(-8))
    .map((l) => (l.length > 240 ? `${l.slice(0, 240)}…` : l))
    .slice(-12);
  let out = picked.join('\n');
  if (out.length > 1200) out = `${out.slice(0, 1200)}…`;
  return out;
}

function startBackend() {
  return new Promise((resolve, reject) => {
    refreshLan();
    if (isLanClient()) {
      const health = `${backendBaseUrl()}/api/health`;
      waitForHttpUrl(health, 40, 400)
        .then(() => {
          console.log(`[backend] LAN client — using ${backendBaseUrl()}`);
          resolve();
        })
        .catch((err) => {
          reject(
            new Error(
              `Cannot reach the main PC at ${backendBaseUrl()}.\n\n${err.message}\n\n` +
                `Check that the main PC is on, “Share this PC on LAN” is enabled, and this address is correct.`
            )
          );
        });
      return;
    }

    const userData = getUserDataDir();
    const { backendDir, serverEntry, distDir } = getBackendPaths();
    const port = Number(lan.port || BACKEND_PORT) || 3001;

    // electron:dev starts Express itself so Vite never proxies to a dead port
    // while the utilityProcess is still booting.
    if (IS_DEV && String(process.env.POS_EXTERNAL_BACKEND || '') === '1') {
      waitForHealth(port, 100, 500)
        .then(() => {
          console.log(`[backend] Using external backend on 127.0.0.1:${port}`);
          resolve();
        })
        .catch((err) => {
          reject(
            new Error(
              `${err.message}\n\nPOS_EXTERNAL_BACKEND=1 but nothing is listening on port ${port}.\n` +
                `Start via npm run electron:dev (backend is launched before Electron).`
            )
          );
        });
      return;
    }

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

    const deviceInfo = license.getDeviceInfo(userData);
    const backupKey = getOrCreateBackupKey(userData);
    const backendEnv = {
      ...process.env,
      POS_DATA_DIR: userData,
      PORT: String(port),
      POS_LAN_LISTEN: lan.lanShare ? '1' : '0',
      HOST: lan.lanShare ? '0.0.0.0' : '127.0.0.1',
      POS_DEVICE_ID: deviceInfo?.deviceId || '',
      POS_DEVICE_FP: deviceInfo?.fingerprintHash || '',
      POS_DEVICE_LABEL: os.hostname(),
      POS_BACKUP_KEY: backupKey,
      APP_VERSION,
      IS_DESKTOP: '1',
      DIST_PATH: distDir,
      POS_REPORTS_DIR: path.join(backendDir, 'reports'),
      ELECTRON_IS_PACKAGED: app.isPackaged ? '1' : '0',
      SHOP_TYPE: EDITION_ID,
      LICENSE_APP_PEPPER: process.env.LICENSE_APP_PEPPER || license.config.appPepper,
    };
    // Packaged builds must never inherit a skip flag into the backend child
    if (app.isPackaged) {
      delete backendEnv.LICENSE_SKIP;
    }
    // Fuse RunAsNode is OFF — never rely on ELECTRON_RUN_AS_NODE (child would
    // boot as a second GUI and quit with code 0 under single-instance lock).
    delete backendEnv.ELECTRON_RUN_AS_NODE;

    let settled = false;
    let logTail = '';
    const appendLog = (chunk) => {
      // Keep a modest buffer; summarizeBackendLog extracts the useful line(s).
      logTail = `${logTail}${String(chunk)}`.slice(-8000);
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      reject(err instanceof Error ? err : new Error(String(err)));
    };
    const ok = () => {
      if (settled) return;
      settled = true;
      resolve();
    };

    // utilityProcess = real Node child without enabling the RunAsNode fuse.
    backendProcess = utilityProcess.fork(serverEntry, [], {
      cwd: backendDir,
      env: backendEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      serviceName: `${PRODUCT_NAME} Backend`,
    });

    if (backendProcess.stdout) {
      backendProcess.stdout.on('data', (d) => {
        appendLog(d);
        console.log(`[backend] ${d}`);
      });
    }
    if (backendProcess.stderr) {
      backendProcess.stderr.on('data', (d) => {
        appendLog(d);
        console.error(`[backend] ${String(d).slice(0, 500)}`);
      });
    }

    backendProcess.on('exit', (code) => {
      if (!settled) {
        const hint =
          summarizeBackendLog(logTail) ||
          'No backend logs. If this persists after rebuild, check Console.app for utility process errors.';
        fail(
          new Error(
            `Backend exited before ready (code ${code}).\n\n${hint}\n\nPaths:\n  Backend: ${serverEntry}\n  Data: ${path.join(userData, 'pos.db')}`
          )
        );
        return;
      }
      backendProcess = null;
      if (isQuitting) return;
      console.error(`Backend exited unexpectedly (code=${code}); restarting…`);
      if (backendRestartTimer) clearTimeout(backendRestartTimer);
      backendRestartTimer = setTimeout(() => {
        backendRestartTimer = null;
        if (isQuitting || backendProcess) return;
        startBackend().catch((err) => {
          console.error('Backend restart failed:', err);
          if (mainWindow && !mainWindow.isDestroyed()) {
            dialog.showErrorBox(
              `${PRODUCT_NAME} — Server stopped`,
              `The database server exited unexpectedly (code ${code}).\n\n${err.message || err}\n\nYour data is saved in:\n${userData}`
            );
          }
        });
      }, 400);
    });

    waitForHealth(port, 100, 500)
      .then(ok)
      .catch((err) => {
        const summary = summarizeBackendLog(logTail);
        const detail = summary ? `\n\nBackend log:\n${summary}` : '';
        fail(
          new Error(
            `${err.message}${detail}\n\nPaths:\n  Backend: ${serverEntry}\n  Data: ${path.join(userData, 'pos.db')}\n\n` +
              `Quit other ${PRODUCT_NAME} windows if port ${port} is already in use.`
          )
        );
      });
  });
}

function waitForHealth(port, maxAttempts, delayMs) {
  return new Promise((resolve, reject) => {
    let attempts = 0;

    const check = () => {
      const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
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
      // utilityProcess.kill() takes no signal argument
      proc.kill();
    } catch {
      done();
      return;
    }
    setTimeout(() => {
      try {
        proc.kill();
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

async function createWindow() {
  const preloadPath = path.join(__dirname, 'preload.cjs');
  const iconPath = getAppIconPath();
  const url = isLanClient() ? backendBaseUrl() : IS_DEV ? getDevFrontendUrl() : backendBaseUrl();

  if (IS_DEV) {
    console.log(`[dev] Waiting for frontend at ${url}…`);
    await waitForHttpUrl(url);
    console.log(`[dev] Frontend ready — loading ${url}`);
  }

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

  mainWindow.loadURL(url);

  void shopBrand.loadShopBrand(getUserDataDir(), { bundledDir: getBundledBrandDir() }).then((brand) => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const chrome = brand?.app;
    const name = chrome?.name;
    if (name) {
      const tagline = chrome.tagline || '';
      mainWindow.setTitle(tagline ? `${name} | ${tagline}` : name);
    }
  });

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
      .get(`${backendBaseUrl()}/api/app/info`, (res) => {
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => {
          try {
            const json = JSON.parse(data);
            resolve({
              ...json,
              electronVersion: process.versions.electron,
              userDataDir: getUserDataDir(),
              dataDir: isLanClient() ? undefined : json.dataDir,
              dbPath: isLanClient() ? undefined : json.dbPath,
              dbProvider: json.dbProvider,
              platform: process.platform,
              lanRole: lan.role,
              lanShare: Boolean(lan.lanShare),
              lanServerUrl: isLanClient() ? lan.serverUrl : undefined,
              lanListenUrls:
                lan.role === 'server' && lan.lanShare
                  ? (lan.ipv4 || []).map((ip) => `http://${ip}:${lan.port || 3001}`)
                  : [],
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
  if (isLanClient()) return { valid: true, locked: false, status: 'skipped' };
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
  if (isLanClient()) {
    return { ok: false, error: 'The database lives on the main PC. Open Data folder there.' };
  }
  shell.openPath(getUserDataDir());
  return { ok: true };
});

ipcMain.handle('backup-database', async () => {
  try {
    await assertLicenseAllowsPrivilegedIpc();
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
  if (isLanClient()) {
    return { ok: false, error: 'Back up the database on the main PC (the one that stores the data).' };
  }
  try {
    const info = await new Promise((resolve) => {
      http
        .get(`${backendBaseUrl()}/api/app/info`, (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => {
            try {
              resolve(JSON.parse(data));
            } catch {
              resolve({});
            }
          });
        })
        .on('error', () => resolve({}));
    });
    const isPg = String(info.dbProvider || '').toLowerCase() === 'postgresql';
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const defaultName = isPg ? `payilo-backup-${stamp}.sql` : `payilo-backup-${stamp}.db`;
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: isPg ? 'Save PostgreSQL backup' : 'Save SQLite backup',
      defaultPath: path.join(app.getPath('documents'), defaultName),
      filters: isPg
        ? [{ name: 'SQL dump', extensions: ['sql'] }]
        : [{ name: 'SQLite database', extensions: ['db'] }],
    });
    if (canceled || !filePath) return { ok: false, cancelled: true };
    // Backend only writes under <userData>/backups — then we copy to the user path.
    const stagingDir = path.join(getUserDataDir(), 'backups');
    fs.mkdirSync(stagingDir, { recursive: true });
    const stagingName = path.basename(filePath);
    const stagingPath = path.join(stagingDir, stagingName);
    if (fs.existsSync(stagingPath)) fs.unlinkSync(stagingPath);
    const body = JSON.stringify({ destPath: stagingPath });
    const backupPath = isPg ? '/api/system/backup-postgres' : '/api/system/backup-sqlite';
    const backupKey = getOrCreateBackupKey(getUserDataDir());
    const result = await new Promise((resolve, reject) => {
      const u = new URL(`${backendBaseUrl()}${backupPath}`);
      const req = http.request(
        {
          hostname: u.hostname,
          port: u.port || 80,
          path: u.pathname,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
            'X-Pos-Backup-Key': backupKey,
          },
        },
        (res) => {
          let data = '';
          res.on('data', (c) => (data += c));
          res.on('end', () => {
            try {
              resolve({ status: res.statusCode, json: JSON.parse(data || '{}') });
            } catch {
              resolve({ status: res.statusCode, json: { error: data } });
            }
          });
        }
      );
      req.on('error', reject);
      req.write(body);
      req.end();
    });
    if (result.status !== 200 || !result.json?.ok) {
      return { ok: false, error: result.json?.error || 'Backup failed' };
    }
    const produced = result.json.path || stagingPath;
    if (path.resolve(produced) !== path.resolve(filePath)) {
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
      fs.copyFileSync(produced, filePath);
    }
    return { ok: true, path: filePath };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});

ipcMain.handle('get-license-status', async () => {
  if (isLanClient()) {
    return {
      status: 'skipped',
      valid: true,
      locked: false,
      message: 'License is checked on the main PC.',
    };
  }
  return license.getLicenseStatus(getUserDataDir());
});

function getBundledBrandDir() {
  const edition = EDITION_ID === 'general' ? 'general' : 'pharmacy';
  if (IS_DEV) return path.join(__dirname, 'branding', edition);
  return shopBrand.bundledBrandDir(process.resourcesPath, edition);
}

ipcMain.handle('get-shop-brand', async () => {
  if (isLanClient()) {
    return {
      locked: false,
      shop: null,
      iconDataUrl: null,
      app: null,
      appIconDataUrl: null,
      error: null,
      source: null,
      print: null,
    };
  }
  return shopBrand.loadShopBrand(getUserDataDir(), { bundledDir: getBundledBrandDir() });
});

ipcMain.handle('get-device-info', async () => {
  return license.getDeviceInfo(getUserDataDir());
});

ipcMain.handle('get-till-proof-headers', async () => {
  return license.getTillProofHeaders(getUserDataDir());
});

ipcMain.handle('activate-license', async (_event, licenseKey, deviceLabel) => {
  if (isLanClient()) {
    throw new Error('Activate the license on the main PC (the database server).');
  }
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

ipcMain.handle('get-lan-config', async () => refreshLan());

ipcMain.handle('save-lan-config', async (_event, patch) => {
  const result = lanConfig.writeLanConfig(getUserDataDir(), patch || {});
  if (result.ok) lan = result.config;
  return result;
});

ipcMain.handle('relaunch-app', async () => {
  app.relaunch();
  app.exit(0);
});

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

      refreshLan();
      if (!isLanClient()) {
        await license.getLicenseStatus(getUserDataDir());
      }
      await startBackend();
      await createWindow();
      setupAutoUpdater();
      if (!isLanClient()) {
        license.startOpportunisticValidation(getUserDataDir, broadcastLicenseStatus);
        powerMonitor.on('resume', () => {
          void runOpportunisticLicenseCheck(false);
        });
        powerMonitor.on('unlock-screen', () => {
          void runOpportunisticLicenseCheck(false);
        });
      }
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
      isQuitting = true;
      void stopBackend().finally(() => app.quit());
    }
  });

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      try {
        if (!backendProcess) {
          await startBackend();
        }
        await createWindow();
      } catch (err) {
        dialog.showErrorBox(`${PRODUCT_NAME} could not start`, err.message || String(err));
      }
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (backendRestartTimer) {
      clearTimeout(backendRestartTimer);
      backendRestartTimer = null;
    }
    license.stopOpportunisticValidation();
    void stopBackend();
  });
}
