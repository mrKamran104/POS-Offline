const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  isDesktop: true,
  getAppInfo: () => ipcRenderer.invoke('get-app-info'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  downloadUpdate: () => ipcRenderer.invoke('download-update'),
  installUpdate: () => ipcRenderer.invoke('install-update'),
  openDataFolder: () => ipcRenderer.invoke('open-data-folder'),
  getLicenseStatus: () => ipcRenderer.invoke('get-license-status'),
  getDeviceInfo: () => ipcRenderer.invoke('get-device-info'),
  activateLicense: (token) => ipcRenderer.invoke('activate-license', token),
  registerDevice: (shopName) => ipcRenderer.invoke('register-device', shopName),
  onUpdateStatus: (callback) => {
    const handler = (_event, data) => callback(data);
    ipcRenderer.on('update-status', handler);
    return () => ipcRenderer.removeListener('update-status', handler);
  },
});
