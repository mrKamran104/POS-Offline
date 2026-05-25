export interface AppInfo {
  appVersion: string;
  schemaVersion?: number;
  targetSchemaVersion?: number;
  isDesktop?: boolean;
  dataDir?: string;
  userDataDir?: string;
  electronVersion?: string;
}

export interface UpdateStatusPayload {
  status: string;
  version?: string;
  message?: string;
  percent?: number;
}

export interface ElectronAPI {
  isDesktop: boolean;
  getAppInfo: () => Promise<AppInfo>;
  checkForUpdates: () => Promise<{ status: string; message?: string; updateInfo?: string }>;
  downloadUpdate: () => Promise<{ status: string }>;
  installUpdate: () => Promise<{ status: string }>;
  openDataFolder: () => Promise<void>;
  onUpdateStatus: (callback: (data: UpdateStatusPayload) => void) => () => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
