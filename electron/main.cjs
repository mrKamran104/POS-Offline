const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { fork } = require('child_process');
const http = require('http');
const { loadLicenseEnv } = require('./loadEnv.cjs');

loadLicenseEnv({
  userDataDir: app.getPath('userData'),
  resourcesPath: app.isPackaged ? process.resourcesPath : undefined,
});

const license = require('./license/index.cjs');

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
    };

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
  if (backendProcess) {
    backendProcess.kill('SIGTERM');
    backendProcess = null;
  }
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

ipcMain.handle('open-data-folder', () => {
  shell.openPath(getUserDataDir());
});

ipcMain.handle('get-license-status', async () => {
  return license.getLicenseStatus(getUserDataDir());
});

ipcMain.handle('get-device-info', async () => {
  return license.getDeviceInfo(getUserDataDir());
});

ipcMain.handle('activate-license', async (_event, token) => {
  return license.activateLicense(getUserDataDir(), token);
});

ipcMain.handle('register-device', async (_event, shopName) => {
  return license.registerDeviceOnline(getUserDataDir(), APP_VERSION, shopName);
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
      await startBackend();
      createWindow();
      setupAutoUpdater();

      license.registerDeviceOnline(getUserDataDir(), APP_VERSION).catch((err) => {
        console.warn('[license] Device registration:', err.message);
      });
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
      stopBackend();
      app.quit();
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
    stopBackend();
  });
}
