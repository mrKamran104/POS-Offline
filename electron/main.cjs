const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const http = require('http');

const IS_DEV = !app.isPackaged;
const BACKEND_PORT = process.env.PORT || '3001';
const APP_VERSION = app.getVersion();

let mainWindow = null;
let backendProcess = null;
let autoUpdater = null;

function getUserDataDir() {
  return app.getPath('userData');
}

function startBackend() {
  return new Promise((resolve, reject) => {
    const userData = getUserDataDir();
    const backendEntry = path.join(__dirname, '..', 'backend', 'server.js');
    const projectRoot = path.join(__dirname, '..');

    backendProcess = spawn(process.execPath, [backendEntry], {
      cwd: projectRoot,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        POS_DATA_DIR: userData,
        PORT: BACKEND_PORT,
        APP_VERSION,
        IS_DESKTOP: '1',
      },
      stdio: 'inherit',
    });

    backendProcess.on('error', reject);
    backendProcess.on('exit', (code) => {
      if (code !== null && code !== 0) {
        console.error(`Backend exited with code ${code}`);
      }
    });

    waitForHealth(60, 500).then(resolve).catch(reject);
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
        reject(new Error('Backend failed to start'));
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

function createWindow() {
  const preloadPath = path.join(__dirname, 'preload.cjs');

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    title: 'Payilo POS',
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
    } catch (err) {
      console.error(err);
      app.exit(1);
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      stopBackend();
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });

  app.on('before-quit', () => {
    stopBackend();
  });
}
