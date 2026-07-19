const { app, BrowserWindow, Menu, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { fork } = require('child_process');
const http = require('http');
const { loadLicenseEnv } = require('./loadEnv.cjs');

loadLicenseEnv({
  userDataDir: app.getPath('userData'),
  resourcesPath: app.isPackaged ? process.resourcesPath : undefined,
  packaged: app.isPackaged,
});

const license = require('./license/index.cjs');
license.config.setPackaged(app.isPackaged);

const IS_DEV = !app.isPackaged;
const BACKEND_PORT = process.env.PORT || '3001';
const APP_VERSION = app.getVersion();

let mainWindow = null;
let backendProcess = null;
let autoUpdater = null;

function getUserDataDir() {
  return app.getPath('userData');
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
          `Backend server not found at:\n${serverEntry}\n\nRebuild the app or reinstall Payilo POS.`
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
            'Payilo POS — Server stopped',
            `The database server exited unexpectedly (code ${code}).\n\nYour data is saved in:\n${userData}`
          );
        }
      }
    });

    waitForHealth(80, 500).then(resolve).catch((err) => {
      reject(
        new Error(
          `${err.message}\n\nPaths:\n  Backend: ${serverEntry}\n  Data: ${userData}/pos.db`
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

function getDbPaths() {
  const dataDir = getUserDataDir();
  const dbFile = path.join(dataDir, 'pos.db');
  return {
    dataDir,
    dbFile,
    walFile: `${dbFile}-wal`,
    shmFile: `${dbFile}-shm`,
  };
}

function isSqliteFile(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    fs.readSync(fd, buf, 0, 16, 0);
    fs.closeSync(fd);
    return buf.toString('utf8', 0, 15) === 'SQLite format 3';
  } catch {
    return false;
  }
}

function httpGetBuffer(urlPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(
      {
        hostname: '127.0.0.1',
        port: BACKEND_PORT,
        path: urlPath,
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const body = Buffer.concat(chunks);
          if (res.statusCode && res.statusCode >= 400) {
            let message = `HTTP ${res.statusCode}`;
            try {
              message = JSON.parse(body.toString()).error || message;
            } catch {
              // ignore
            }
            reject(new Error(message));
            return;
          }
          const filename =
            res.headers['x-backup-filename'] ||
            `payilo-pos-backup-${new Date().toISOString().slice(0, 10)}.db`;
          resolve({ buffer: body, filename: String(filename) });
        });
      }
    );
    req.on('error', reject);
    req.setTimeout(120000, () => {
      req.destroy();
      reject(new Error('Backup request timed out'));
    });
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
    title: 'Payilo POS',
    show: false,
    autoHideMenuBar: true,
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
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
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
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
            });
          } catch {
            resolve({ appVersion: APP_VERSION, isDesktop: true });
          }
        });
      })
      .on('error', () => resolve({ appVersion: APP_VERSION, isDesktop: true }));
  });
});

ipcMain.handle('check-for-updates', async () => {
  if (IS_DEV || !autoUpdater) {
    return { status: 'dev', message: 'Updates only work in installed desktop app' };
  }
  try {
    const result = await autoUpdater.checkForUpdates();
    return { status: 'checking', updateInfo: result?.updateInfo?.version };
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

ipcMain.handle('backup-database', async (_event, userId) => {
  try {
    await assertLicenseAllowsPrivilegedIpc();
    if (!userId) {
      return { ok: false, error: 'Not signed in' };
    }
    const { buffer, filename } = await httpGetBuffer('/api/backup', {
      'X-User-Id': String(userId),
    });

    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: 'Save Payilo POS Backup',
      defaultPath: filename,
      filters: [
        { name: 'SQLite Database', extensions: ['db'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });

    if (canceled || !filePath) {
      return { canceled: true };
    }

    fs.writeFileSync(filePath, buffer);
    return { ok: true, path: filePath, filename: path.basename(filePath), size: buffer.length };
  } catch (e) {
    return { ok: false, error: e.message || String(e) };
  }
});

ipcMain.handle('restore-database', async () => {
  try {
    await assertLicenseAllowsPrivilegedIpc();
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: 'Restore Payilo POS Backup',
      properties: ['openFile'],
      filters: [
        { name: 'SQLite Database', extensions: ['db'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });

    if (canceled || !filePaths?.length) {
      return { canceled: true };
    }

    const source = filePaths[0];
    if (!isSqliteFile(source)) {
      return { ok: false, error: 'Selected file is not a valid SQLite database backup.' };
    }

    const confirm = await dialog.showMessageBox(mainWindow, {
      type: 'warning',
      buttons: ['Cancel', 'Restore & Restart'],
      defaultId: 0,
      cancelId: 0,
      title: 'Restore database?',
      message: 'Replace the current shop database with this backup?',
      detail:
        'All current products, sales, and settings will be replaced by the backup.\n\nA safety copy of the current database will be kept. The app will restart after restore.',
    });

    if (confirm.response !== 1) {
      return { canceled: true };
    }

    const { dataDir, dbFile, walFile, shmFile } = getDbPaths();
    await stopBackend();

    // Brief pause so Windows releases file locks
    await new Promise((r) => setTimeout(r, 400));

    const safetyDir = path.join(dataDir, 'backups');
    fs.mkdirSync(safetyDir, { recursive: true });
    if (fs.existsSync(dbFile)) {
      const safetyName = `pos-before-restore-${Date.now()}.db`;
      fs.copyFileSync(dbFile, path.join(safetyDir, safetyName));
    }

    for (const extra of [walFile, shmFile]) {
      try {
        if (fs.existsSync(extra)) fs.unlinkSync(extra);
      } catch {
        // ignore
      }
    }

    fs.copyFileSync(source, dbFile);

    await startBackend();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.reload();
    }
    return { ok: true };
  } catch (e) {
    try {
      if (!backendProcess) {
        await startBackend();
      }
    } catch {
      // ignore secondary failure
    }
    return { ok: false, error: e.message || String(e) };
  }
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
      license.startOpportunisticValidation(getUserDataDir);
    } catch (err) {
      console.error(err);
      dialog.showErrorBox(
        'Payilo POS could not start',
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
        dialog.showErrorBox('Payilo POS could not start', err.message || String(err));
      }
    }
  });

  app.on('before-quit', () => {
    license.stopOpportunisticValidation();
    void stopBackend();
  });
}
