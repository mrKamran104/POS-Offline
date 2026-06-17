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

export interface LicenseStatus {
  status: 'valid' | 'grace' | 'missing' | 'expired' | 'invalid' | 'skipped' | 'pending';
  valid: boolean;
  locked: boolean;
  message?: string;
  startsAt?: string;
  expiresAt?: string;
  graceEndsAt?: string;
  graceDays?: number;
  daysRemaining?: number;
  graceDaysRemaining?: number;
  activatedAt?: string;
  accountName?: string;
  deviceId?: string;
  licenseId?: string;
}

export interface DeviceInfo {
  deviceId: string;
  createdAt?: string;
  fingerprintMeta?: Record<string, string>;
}

export interface ElectronAPI {
  isDesktop: boolean;
  getAppInfo: () => Promise<AppInfo>;
  getLicenseStatus: () => Promise<LicenseStatus>;
  getDeviceInfo: () => Promise<DeviceInfo>;
  activateLicense: (token: string) => Promise<LicenseStatus>;
  registerDevice: (shopName?: string) => Promise<unknown>;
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
