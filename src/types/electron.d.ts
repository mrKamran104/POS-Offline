export interface AppInfo {
  appVersion: string;
  schemaVersion?: number;
  targetSchemaVersion?: number;
  isDesktop?: boolean;
  dataDir?: string;
  userDataDir?: string;
  /** Absolute path to SQLite file (platform path separators). */
  dbPath?: string;
  /** sqlite | postgresql */
  dbProvider?: string;
  lanListen?: boolean;
  lanRole?: 'server' | 'client';
  lanShare?: boolean;
  lanServerUrl?: string;
  lanListenUrls?: string[];
  /** Build-time shop edition: pharmacy | general. */
  shopTypeMode?: 'pharmacy' | 'general' | string;
  /** Always true — edition is locked by the build. */
  shopTypeLocked?: boolean;
  /** Active edition (same as shopTypeMode). */
  shopType?: string;
  /** Display product name: Payilo Pharmacy | Payilo Retail. */
  productName?: string;
  /** Node process.platform from Electron (win32 / darwin / linux). */
  platform?: string;
  electronVersion?: string;
}

export interface UpdateStatusPayload {
  status: string;
  version?: string;
  message?: string;
  percent?: number;
}

export type LicenseStatusType =
  | 'valid'
  | 'missing'
  | 'validation_required'
  | 'clock_tamper'
  | 'invalid'
  | 'skipped'
  | 'expired'
  | 'grace'
  | 'pending';

export interface LicenseStatus {
  status: LicenseStatusType;
  valid: boolean;
  locked: boolean;
  requiresOnline?: boolean;
  /** True when valid but within 7 days of online validation deadline. */
  validationWarning?: boolean;
  message?: string;
  licenseKey?: string;
  planName?: string;
  maxDevices?: number;
  customerName?: string;
  accountName?: string;
  deviceId?: string;
  licenseId?: string;
  nextValidationAt?: string;
  daysRemaining?: number;
  activatedAt?: string;
  tokenEpoch?: number;
  /** @deprecated v1 fields — kept for backward compat in display helpers */
  startsAt?: string;
  expiresAt?: string;
  graceEndsAt?: string;
  graceDays?: number;
  graceDaysRemaining?: number;
}

export interface DeviceInfo {
  deviceId: string;
  fingerprintHash?: string;
  fingerprintMismatch?: boolean;
  createdAt?: string;
  fingerprintMeta?: Record<string, string | number | boolean>;
}

export interface ElectronAPI {
  isDesktop: boolean;
  getAppInfo: () => Promise<AppInfo>;
  getLanConfig: () => Promise<{
    role: 'server' | 'client';
    lanShare: boolean;
    port: number;
    serverUrl: string;
    ipv4: string[];
  }>;
  saveLanConfig: (patch: {
    role?: 'server' | 'client';
    lanShare?: boolean;
    port?: number;
    serverUrl?: string;
  }) => Promise<{
    ok: boolean;
    error?: string;
    config?: {
      role: 'server' | 'client';
      lanShare: boolean;
      port: number;
      serverUrl: string;
      ipv4: string[];
    };
  }>;
  relaunchApp: () => Promise<void>;
  getLicenseStatus: () => Promise<LicenseStatus>;
  getShopBrand: () => Promise<{
    locked: boolean;
    shop: {
      name: string;
      phone: string;
      email: string;
      address: string;
      footerText?: string;
      promoThermal?: string;
      promoA4?: string;
      promoReport?: string;
    } | null;
    iconDataUrl: string | null;
    app: {
      name: string;
      shortName?: string;
      tagline: string;
      promoThermal?: string;
      promoA4?: string;
      promoReport?: string;
    } | null;
    appIconDataUrl: string | null;
    error: string | null;
    source?: 'user' | 'bundled' | null;
    print?: import('@/lib/applyBrandPrint').ShopBrandPrint | null;
  }>;
  getDeviceInfo: () => Promise<DeviceInfo>;
  /** HMAC till identity headers (computed in Electron main — pepper stays out of renderer). */
  getTillProofHeaders?: () => Promise<Record<string, string> | null>;
  activateLicense: (licenseKey: string, deviceLabel?: string) => Promise<LicenseStatus>;
  validateLicenseOnline: () => Promise<LicenseStatus>;
  /** Validate online; device remove/block → local lock. Does not throw for expected errors. */
  checkLicense: () => Promise<{
    source: 'online' | 'local';
    status: LicenseStatus;
    message?: string;
  }>;
  /** Quiet online check (blocked/deactivate → local revoke). Returns null if skipped/offline. */
  tryLicenseOnlineCheck: () => Promise<LicenseStatus | null>;
  checkForUpdates: () => Promise<{
    status: string;
    message?: string;
    version?: string;
    updateInfo?: string;
  }>;
  downloadUpdate: () => Promise<{ status: string }>;
  installUpdate: () => Promise<{ status: string }>;
  openDataFolder: () => Promise<void | { ok?: boolean; error?: string }>;
  backupDatabase: () => Promise<{ ok: boolean; path?: string; cancelled?: boolean; error?: string }>;
  onUpdateStatus: (callback: (data: UpdateStatusPayload) => void) => () => void;
  onLicenseStatus: (callback: (data: LicenseStatus) => void) => () => void;
  listPrinters: () => Promise<{ name: string; displayName: string; isDefault: boolean }[]>;
  printHtmlSilent: (opts: {
    html: string;
    deviceName?: string;
    silent?: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  openCashDrawer: (printerName?: string) => Promise<{ ok: boolean; error?: string }>;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

export {};
