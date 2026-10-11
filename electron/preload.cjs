const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isDesktop: true,
  getAppInfo: () => ipcRenderer.invoke('get-app-info'),
  getLanConfig: () => ipcRenderer.invoke('get-lan-config'),
  saveLanConfig: (patch) => ipcRenderer.invoke('save-lan-config', patch),
  relaunchApp: () => ipcRenderer.invoke('relaunch-app'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  downloadUpdate: () => ipcRenderer.invoke('download-update'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  openDataFolder: () => ipcRenderer.invoke('open-data-folder'),
  backupDatabase: () => ipcRenderer.invoke('backup-database'),
  getLicenseStatus: () => ipcRenderer.invoke('get-license-status'),
  getShopBrand: () => ipcRenderer.invoke('get-shop-brand'),
  getDeviceInfo: () => ipcRenderer.invoke('get-device-info'),
  getTillProofHeaders: () => ipcRenderer.invoke('get-till-proof-headers'),
  activateLicense: (licenseKey, deviceLabel) =>
    ipcRenderer.invoke('activate-license', licenseKey, deviceLabel),
  validateLicenseOnline: () => ipcRenderer.invoke('validate-license-online'),
  checkLicense: () => ipcRenderer.invoke('check-license'),
  tryLicenseOnlineCheck: () => ipcRenderer.invoke('try-license-online-check'),
  listPrinters: () => ipcRenderer.invoke('list-printers'),
  printHtmlSilent: (opts) => ipcRenderer.invoke('print-html-silent', opts),
  openCashDrawer: (printerName) => ipcRenderer.invoke('open-cash-drawer', printerName),
  onUpdateStatus: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('update-status', handler);
    return () => ipcRenderer.removeListener('update-status', handler);
  },
  onLicenseStatus: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('license-status', handler);
    return () => ipcRenderer.removeListener('license-status', handler);
  },
});
