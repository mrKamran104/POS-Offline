import { useState, useEffect, useMemo, useRef } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { usePermissions } from '@/hooks/usePermissions';
import { mergePrintTemplate, DEFAULT_LOW_STOCK_THRESHOLD } from '@/lib/print/types';
import { DEFAULT_CURRENCY, DEFAULT_TIMEZONE } from '@/lib/shopLocale';
import { useEditionBrand } from '@/hooks/useEditionBrand';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { PasswordInput } from '@/components/ui/password-input';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { Save, Loader2, Settings, LayoutTemplate, PlugZap } from 'lucide-react';
import { LicenseInfoCard } from '@/components/LicenseInfoCard';
import { SoftwareInfoCard } from '@/components/SoftwareInfoCard';
import { NetworkPcCard } from '@/components/NetworkPcCard';
import { SetupPanel, SetupField, SetupToggleRow } from '@/components/setup/SetupForm';
import { api } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';
import {
  SETTINGS_FIELD_LIMITS,
  clampSettingsText,
  getSettingsTextCountProps,
  getTaxRateCounterProps,
} from '@/lib/fieldLimits';
import { isDesktopApp } from '@/lib/isDesktop';
import { PageShell, PageScroll } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';

function parseOptionalNumber(raw: string): number | null {
  if (raw.trim() === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

export default function SettingsPage() {
  const { canAccessPage } = usePermissions();
  const { toast } = useToast();
  const { edition: buildEdition } = useEditionBrand();
  const {
    settings: invoiceSettings,
    loading: invoiceLoading,
    loadError,
    updateSettings: updateInvoice,
    refetch,
  } = useInvoiceSettings();
  const [showBatchExpiry, setShowBatchExpiry] = useState(false);
  const [lowStockThreshold, setLowStockThreshold] = useState(String(DEFAULT_LOW_STOCK_THRESHOLD));
  const [enableDayClose, setEnableDayClose] = useState(true);
  const [enableCustomers, setEnableCustomers] = useState(false);
  const [confirmCashierOnBill, setConfirmCashierOnBill] = useState(true);
  const [taxEnabled, setTaxEnabled] = useState(false);
  const [taxInclusive, setTaxInclusive] = useState(false);
  const [discountDefault, setDiscountDefault] = useState('');
  const [taxRatePercent, setTaxRatePercent] = useState('0');
  const [taxLabel, setTaxLabel] = useState('VAT');
  const [expiryWarnDays, setExpiryWarnDays] = useState('30');
  const [fbrEnabled, setFbrEnabled] = useState(false);
  const [fbrEnvironment, setFbrEnvironment] = useState<'sandbox' | 'production'>('sandbox');
  const [fbrApiToken, setFbrApiToken] = useState('');
  const [fbrSellerNtn, setFbrSellerNtn] = useState('');
  const [fbrProvince, setFbrProvince] = useState('Punjab');
  const [fbrScenarioId, setFbrScenarioId] = useState('SN001');
  const [fbrDefaultHsCode, setFbrDefaultHsCode] = useState('3004.9099');
  const [fbrTesting, setFbrTesting] = useState(false);
  const [managerPin, setManagerPin] = useState('');
  const [clearManagerPin, setClearManagerPin] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{
    lowStock?: string;
    expiry?: string;
    taxRate?: string;
    discountDefault?: string;
  }>({});
  const [hydrated, setHydrated] = useState(false);
  const hydratedRef = useRef(false);
  const isDesktop = isDesktopApp();
  const allowed = canAccessPage('settings');
  const templatesOnly = canAccessPage('templates') && !canAccessPage('settings');

  // After license unlock, stale loadError can remain until Retry — auto-refresh once.
  useEffect(() => {
    if (loadError || !invoiceSettings.id) {
      void refetch();
    }
    // only on mount / when page opens with broken settings
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const managerPinConfigured = useMemo(
    () => Boolean(mergePrintTemplate(invoiceSettings.templateConfig).managerPinConfigured),
    [invoiceSettings.templateConfig]
  );

  const savedSnapshot = useMemo(() => {
    if (invoiceLoading || loadError || !invoiceSettings.id || !hydrated) return null;
    const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
    return {
      showBatchExpiry: tpl.showBatchExpiry,
      lowStockThreshold: String(tpl.lowStockThreshold),
      enableDayClose: tpl.enableDayClose,
      enableCustomers: tpl.enableCustomers,
      confirmCashierOnBill: tpl.confirmCashierOnBill,
      taxEnabled: tpl.taxEnabled,
      taxInclusive: Boolean(tpl.taxInclusive),
      discountDefault: (tpl.discountDefault ?? 0) > 0 ? String(tpl.discountDefault) : '',
      taxRatePercent: String(tpl.taxRatePercent),
      taxLabel: tpl.taxLabel || 'VAT',
      expiryWarnDays: String(tpl.expiryWarnDays),
      fbrEnabled: tpl.fbr.enabled,
      fbrEnvironment: tpl.fbr.environment,
      fbrApiToken: tpl.fbr.apiToken,
      fbrSellerNtn: tpl.fbr.sellerNTNCNIC,
      fbrProvince: tpl.fbr.sellerProvince,
      fbrScenarioId: tpl.fbr.scenarioId,
      fbrDefaultHsCode: tpl.fbr.defaultHsCode,
    };
  }, [invoiceLoading, loadError, invoiceSettings, hydrated]);

  const isDirty = useMemo(() => {
    if (!savedSnapshot) return false;
    const taxRateDirty = taxEnabled
      ? Number(taxRatePercent) !== Number(savedSnapshot.taxRatePercent)
      : false;
    return (
      showBatchExpiry !== savedSnapshot.showBatchExpiry ||
      lowStockThreshold !== savedSnapshot.lowStockThreshold ||
      enableDayClose !== savedSnapshot.enableDayClose ||
      enableCustomers !== savedSnapshot.enableCustomers ||
      confirmCashierOnBill !== savedSnapshot.confirmCashierOnBill ||
      taxEnabled !== savedSnapshot.taxEnabled ||
      taxInclusive !== savedSnapshot.taxInclusive ||
      (discountDefault.trim() || '') !== (savedSnapshot.discountDefault || '') ||
      taxRateDirty ||
      (taxLabel.trim() || 'VAT') !== savedSnapshot.taxLabel ||
      expiryWarnDays !== savedSnapshot.expiryWarnDays ||
      fbrEnabled !== savedSnapshot.fbrEnabled ||
      fbrEnvironment !== savedSnapshot.fbrEnvironment ||
      fbrApiToken !== savedSnapshot.fbrApiToken ||
      fbrSellerNtn.replace(/\D/g, '') !== savedSnapshot.fbrSellerNtn ||
      fbrProvince !== savedSnapshot.fbrProvince ||
      fbrScenarioId !== savedSnapshot.fbrScenarioId ||
      fbrDefaultHsCode !== savedSnapshot.fbrDefaultHsCode ||
      managerPin.trim() !== '' ||
      clearManagerPin
    );
  }, [
    savedSnapshot,
    showBatchExpiry,
    lowStockThreshold,
    enableDayClose,
    enableCustomers,
    confirmCashierOnBill,
    taxEnabled,
    taxInclusive,
    discountDefault,
    taxRatePercent,
    taxLabel,
    expiryWarnDays,
    fbrEnabled,
    fbrEnvironment,
    fbrApiToken,
    fbrSellerNtn,
    fbrProvince,
    fbrScenarioId,
    fbrDefaultHsCode,
    managerPin,
    clearManagerPin,
  ]);

  // Hydrate once — never wipe fields while the user is editing.
  useEffect(() => {
    if (invoiceLoading || loadError || !invoiceSettings.id) return;
    if (hydratedRef.current) return;
    const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
    setShowBatchExpiry(tpl.showBatchExpiry);
    setLowStockThreshold(String(tpl.lowStockThreshold));
    setEnableDayClose(tpl.enableDayClose);
    setEnableCustomers(tpl.enableCustomers);
    setConfirmCashierOnBill(tpl.confirmCashierOnBill);
    setTaxEnabled(tpl.taxEnabled);
    setTaxInclusive(Boolean(tpl.taxInclusive));
    // Settings only configures a default % — amount mode is not offered here.
    setDiscountDefault(
      tpl.discountMode === 'percent' && (tpl.discountDefault ?? 0) > 0
        ? String(tpl.discountDefault)
        : ''
    );
    setTaxRatePercent(String(tpl.taxRatePercent));
    setTaxLabel(tpl.taxLabel || 'VAT');
    setExpiryWarnDays(String(tpl.expiryWarnDays));
    setFbrEnabled(tpl.fbr.enabled);
    setFbrEnvironment(tpl.fbr.environment);
    setFbrApiToken(tpl.fbr.apiToken);
    setFbrSellerNtn(tpl.fbr.sellerNTNCNIC);
    setFbrProvince(tpl.fbr.sellerProvince);
    setFbrScenarioId(tpl.fbr.scenarioId);
    setFbrDefaultHsCode(tpl.fbr.defaultHsCode);
    hydratedRef.current = true;
    setHydrated(true);
  }, [invoiceLoading, loadError, invoiceSettings.id, invoiceSettings.templateConfig]);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  if (!invoiceLoading && templatesOnly && import.meta.env.DEV) {
    return <Navigate to="/templates" replace />;
  }

  if (!invoiceLoading && !allowed) {
    return <Navigate to="/pos" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invoiceSettings.id) {
      toast({ title: 'Settings not loaded', variant: 'destructive' });
      return;
    }

    const lowParsed = parseOptionalNumber(lowStockThreshold);
    const expiryParsed = parseOptionalNumber(expiryWarnDays);
    const taxParsed = parseOptionalNumber(taxRatePercent);
    const discountDefaultParsed =
      discountDefault.trim() === '' ? 0 : parseOptionalNumber(discountDefault);
    const nextErrors: typeof fieldErrors = {};
    const { lowStockMin, lowStockMax, expiryMin, expiryMax, taxRateMin, taxRateMax } = SETTINGS_FIELD_LIMITS;

    const currentShopType = mergePrintTemplate(invoiceSettings.templateConfig).shopType;
    const batchOn = currentShopType === 'pharmacy' || showBatchExpiry;
    if (lowParsed == null || lowParsed < lowStockMin || lowParsed > lowStockMax) {
      nextErrors.lowStock = `Use ${lowStockMin}–${lowStockMax} (packs for pack items, pieces for plain)`;
    }
    if (batchOn && (expiryParsed == null || expiryParsed < expiryMin || expiryParsed > expiryMax)) {
      nextErrors.expiry = `Use ${expiryMin}–${expiryMax} days`;
    }
    if (taxEnabled && (taxParsed == null || taxParsed < taxRateMin || taxParsed > taxRateMax)) {
      nextErrors.taxRate = `Use ${taxRateMin}–${taxRateMax}%`;
    }
    if (discountDefaultParsed == null || discountDefaultParsed < 0) {
      nextErrors.discountDefault = 'Enter a valid number, or leave blank';
    } else if (discountDefaultParsed > 100) {
      nextErrors.discountDefault = 'Use 0–100%';
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      toast({ title: 'Fix the highlighted fields', variant: 'destructive' });
      return;
    }

    const parsedDiscountDefault = Math.min(100, Math.max(0, discountDefaultParsed!));
    const parsedThreshold = Math.min(
      SETTINGS_FIELD_LIMITS.lowStockMax,
      Math.max(SETTINGS_FIELD_LIMITS.lowStockMin, Math.floor(lowParsed!))
    );
    const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
    const parsedExpiryWarn = batchOn
      ? Math.min(
          SETTINGS_FIELD_LIMITS.expiryMax,
          Math.max(SETTINGS_FIELD_LIMITS.expiryMin, Math.floor(expiryParsed!))
        )
      : tpl.expiryWarnDays;
    const clampedText = clampSettingsText({
      currencySymbol: tpl.currencySymbol || DEFAULT_CURRENCY,
      taxLabel: taxLabel.trim() || 'VAT',
    });
    const rateToKeep = taxEnabled
      ? Math.min(SETTINGS_FIELD_LIMITS.taxRateMax, Math.max(SETTINGS_FIELD_LIMITS.taxRateMin, taxParsed!))
      : Math.min(
          SETTINGS_FIELD_LIMITS.taxRateMax,
          Math.max(
            SETTINGS_FIELD_LIMITS.taxRateMin,
            Number.isFinite(Number(taxRatePercent)) && taxRatePercent.trim() !== ''
              ? Number(taxRatePercent)
              : tpl.taxRatePercent
          )
        );

    setSaving(true);
    try {
      await updateInvoice({
        templateConfig: {
          ...tpl,
          currencySymbol: clampedText.currencySymbol,
          timezone: tpl.timezone || DEFAULT_TIMEZONE,
          shopType: tpl.shopType,
          showBatchExpiry: tpl.shopType === 'pharmacy' ? true : showBatchExpiry,
          lowStockThreshold: parsedThreshold,
          enableDayClose,
          enableSuppliers: true,
          enablePurchases: true,
          enableCustomers,
          enableQuotations: true,
          confirmCashierOnBill,
          taxEnabled,
          taxInclusive: taxEnabled ? taxInclusive : false,
          discountMode: 'percent',
          discountDefault: parsedDiscountDefault,
          taxRatePercent: rateToKeep,
          taxLabel: clampedText.taxLabel,
          expiryWarnDays: parsedExpiryWarn,
          fbr: {
            ...tpl.fbr,
            enabled: fbrEnabled,
            environment: fbrEnvironment,
            apiToken: fbrApiToken.trim(),
            sellerNTNCNIC: fbrSellerNtn.replace(/\D/g, ''),
            sellerProvince: fbrProvince.trim() || 'Punjab',
            scenarioId: fbrScenarioId.trim() || 'SN001',
            defaultHsCode: fbrDefaultHsCode.trim() || '3004.9099',
          },
          ...(managerPin.trim() ? { managerPin: managerPin.trim() } : {}),
          ...(clearManagerPin ? { clearManagerPin: true } : {}),
        },
      });
      setTaxLabel(clampedText.taxLabel);
      setDiscountDefault(parsedDiscountDefault > 0 ? String(parsedDiscountDefault) : '');
      setLowStockThreshold(String(parsedThreshold));
      setTaxRatePercent(String(rateToKeep));
      setExpiryWarnDays(String(parsedExpiryWarn));
      setManagerPin('');
      setClearManagerPin(false);
      setFieldErrors({});
      toast({ title: 'Settings saved' });
    } catch {
      toast({ title: 'Failed to save settings', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (invoiceLoading) {
    return (
      <PageShell fillViewport>
        <div className="flex flex-1 items-center justify-center min-h-[400px]">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      </PageShell>
    );
  }

  if (loadError || !invoiceSettings.id) {
    return (
      <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
        <PageTitleBar title="Settings" icon={Settings} subtitle="Could not load shop settings" />
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
          <p>Settings failed to load. If you just validated your license, try again.</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8"
            disabled={invoiceLoading}
            onClick={() => void refetch()}
          >
            {invoiceLoading ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : null}
            Retry
          </Button>
        </div>
      </PageShell>
    );
  }

  const taxPreviewRate = taxEnabled
    ? Math.min(SETTINGS_FIELD_LIMITS.taxRateMax, Math.max(SETTINGS_FIELD_LIMITS.taxRateMin, Number(taxRatePercent) || 0))
    : 0;
  const taxPreviewAmount =
    taxPreviewRate > 0 ? Math.round(((1000 * taxPreviewRate) / 100) * 100) / 100 : 0;

  const shopEdition = buildEdition;
  // Lock batch/expiry from the installed edition — not a possibly-stale DB shopType.
  const batchLockedOn = buildEdition === 'pharmacy';

  const confirmLeaveIfDirty = (e: React.MouseEvent) => {
    if (!isDirty) return;
    if (!window.confirm('You have unsaved changes. Leave without saving?')) {
      e.preventDefault();
    }
  };

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Settings"
        icon={Settings}
        subtitle="Shop rules · stock · alerts"
        notice={
          isDirty ? (
            <span className="text-amber-700 dark:text-amber-400">Unsaved changes — click Save to apply.</span>
          ) : undefined
        }
        actions={
          <>
            {import.meta.env.DEV ? (
            <Button type="button" variant="outline" size="sm" className="h-8" asChild>
              <Link to="/templates" onClick={confirmLeaveIfDirty}>
                <LayoutTemplate className="mr-1.5 h-3.5 w-3.5" />
                Brand Studio
              </Link>
            </Button>
            ) : null}
            <Button
              type="submit"
              form="shop-settings-form"
              size="sm"
              disabled={saving || !isDirty}
              className="h-8 font-bold"
            >
              {saving ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  <Save className="mr-1.5 h-3.5 w-3.5" />
                  Save
                </>
              )}
            </Button>
          </>
        }
      />

      <PageScroll>
        <div className="grid grid-cols-1 items-start gap-2 pt-2 pb-3 lg:grid-cols-[minmax(0,1fr)_minmax(380px,560px)]">
          <form id="shop-settings-form" onSubmit={handleSubmit} className="min-w-0 space-y-2">
            <SetupPanel
              title="Sales & modules"
              description="How sales work day to day — close the day, customers, tax, and stock rules."
            >
              <div>
                <SetupToggleRow
                  id="enableDayClose"
                  label="Day close"
                  hint="End-of-day drawer count and close"
                  checked={enableDayClose}
                  onCheckedChange={setEnableDayClose}
                />
                <SetupToggleRow
                  id="enableCustomers"
                  label="Customer master"
                  hint="Saved customers & credit. Off = name on bill only"
                  checked={enableCustomers}
                  onCheckedChange={setEnableCustomers}
                />
                <SetupToggleRow
                  id="confirmCashierOnBill"
                  label="Confirm cashier on bill"
                  hint="Ask short User ID + PIN before each save (shared PC)"
                  checked={confirmCashierOnBill}
                  onCheckedChange={setConfirmCashierOnBill}
                />
                <SetupToggleRow
                  id="taxEnabled"
                  label="Tax on sale bills"
                  hint={
                    shopEdition === 'pharmacy'
                      ? 'Usually leave off — pharmacy receipts rarely show tax. Enter GST on Purchases instead.'
                      : 'Optional tax line on sale bills after discount'
                  }
                  checked={taxEnabled}
                  onCheckedChange={setTaxEnabled}
                />
                {shopEdition !== 'pharmacy' && (
                  <SetupToggleRow
                    id="showBatchExpiry"
                    label="Batch & expiry on items"
                    hint="Track batch/expiry and block bad sales"
                    checked={showBatchExpiry}
                    onCheckedChange={setShowBatchExpiry}
                  />
                )}
              </div>

              {taxEnabled && (
                <div className="mt-2.5 grid grid-cols-1 gap-2.5 border-t border-border/60 pt-2.5 sm:grid-cols-2">
                  <SetupField
                    label="Rate (%)"
                    htmlFor="taxRatePercent"
                    hint={
                      shopEdition === 'pharmacy'
                        ? 'Only if you turn sale tax on — medicines often use supplier-side GST, not this'
                        : 'Enter your shop GST / VAT rate (e.g. 18)'
                    }
                    error={fieldErrors.taxRate}
                    {...getTaxRateCounterProps(taxRatePercent)}
                  >
                    <Input
                      id="taxRatePercent"
                      type="number"
                      min={SETTINGS_FIELD_LIMITS.taxRateMin}
                      max={SETTINGS_FIELD_LIMITS.taxRateMax}
                      step="0.01"
                      value={taxRatePercent}
                      onChange={(e) => setTaxRatePercent(e.target.value)}
                      className="h-9 text-sm"
                      placeholder="18"
                    />
                  </SetupField>
                  <SetupField
                    label="Label on receipt"
                    htmlFor="taxLabel"
                    hint="Word printed on the bill next to tax (e.g. GST, VAT)"
                    {...getSettingsTextCountProps('taxLabel', taxLabel.length)}
                  >
                    <Input
                      id="taxLabel"
                      value={taxLabel}
                      onChange={(e) =>
                        setTaxLabel(e.target.value.slice(0, SETTINGS_FIELD_LIMITS.taxLabel))
                      }
                      className="h-9 text-sm"
                      placeholder="GST"
                    />
                  </SetupField>
                  <p className="text-[10px] text-muted-foreground sm:col-span-2">
                    {taxInclusive ? (
                      <>
                        Example: 1,000 includes {taxLabel.trim() || 'VAT'} {taxPreviewRate}% (
                        {Math.round(((1000 * taxPreviewRate) / (100 + taxPreviewRate)) * 100) / 100}{' '}
                        tax) — total stays 1,000.00
                      </>
                    ) : (
                      <>
                        Example: 1,000 + {taxLabel.trim() || 'VAT'} {taxPreviewRate}% ={' '}
                        <span className="font-semibold text-foreground tabular-nums">
                          {(1000 + taxPreviewAmount).toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </span>
                      </>
                    )}
                  </p>
                  <label className="flex items-start gap-2 sm:col-span-2 text-sm">
                    <Checkbox
                      checked={taxInclusive}
                      onCheckedChange={(v) => setTaxInclusive(!!v)}
                      className="mt-0.5"
                    />
                    <span>
                      <span className="font-medium">Prices include tax</span>
                      <span className="block text-[10px] text-muted-foreground">
                        MRP already has GST — extract a tax line instead of adding on top
                      </span>
                    </span>
                  </label>
                </div>
              )}

              <div className="mt-2.5 space-y-2.5 border-t border-border/60 pt-2.5">
                <SetupToggleRow
                  id="fbrEnabled"
                  label="FBR Digital Invoicing"
                  hint="Post each sale to FBR when token + NTN are set. Receipt shows FBR # and QR."
                  checked={fbrEnabled}
                  onCheckedChange={setFbrEnabled}
                />
                {fbrEnabled && (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <SetupField label="Environment" htmlFor="fbrEnvironment" hint="Use Sandbox until FBR approves production">
                      <select
                        id="fbrEnvironment"
                        className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                        value={fbrEnvironment}
                        onChange={(e) =>
                          setFbrEnvironment(e.target.value === 'production' ? 'production' : 'sandbox')
                        }
                      >
                        <option value="sandbox">Sandbox</option>
                        <option value="production">Production</option>
                      </select>
                    </SetupField>
                    <SetupField
                      label="Seller NTN / CNIC"
                      htmlFor="fbrSellerNtn"
                      hint="7-digit NTN or 13-digit CNIC (digits only)"
                    >
                      <Input
                        id="fbrSellerNtn"
                        value={fbrSellerNtn}
                        onChange={(e) => setFbrSellerNtn(e.target.value.replace(/\D/g, '').slice(0, 13))}
                        className="h-9 text-sm font-mono"
                        placeholder="1234567"
                      />
                    </SetupField>
                    <SetupField
                      label="API token (Bearer)"
                      htmlFor="fbrApiToken"
                      hint={
                        mergePrintTemplate(invoiceSettings.templateConfig).fbr.apiTokenConfigured &&
                        !fbrApiToken.trim()
                          ? 'Token saved on server — leave blank to keep, or paste a new one'
                          : 'From FBR / PRAL portal — paste when the shop provides it'
                      }
                      className="sm:col-span-2"
                    >
                      <PasswordInput
                        id="fbrApiToken"
                        value={fbrApiToken}
                        onChange={(e) => setFbrApiToken(e.target.value)}
                        className="h-9 text-sm font-mono"
                        placeholder={
                          mergePrintTemplate(invoiceSettings.templateConfig).fbr.apiTokenConfigured
                            ? '•••••••• (saved)'
                            : 'Paste token'
                        }
                        autoComplete="off"
                      />
                    </SetupField>
                    <SetupField label="Seller province" htmlFor="fbrProvince">
                      <Input
                        id="fbrProvince"
                        value={fbrProvince}
                        onChange={(e) => setFbrProvince(e.target.value.slice(0, 40))}
                        className="h-9 text-sm"
                        placeholder="Punjab"
                      />
                    </SetupField>
                    <SetupField
                      label="Default HS code"
                      htmlFor="fbrHs"
                      hint="Used on lines until per-item HS codes exist"
                    >
                      <Input
                        id="fbrHs"
                        value={fbrDefaultHsCode}
                        onChange={(e) => setFbrDefaultHsCode(e.target.value.slice(0, 20))}
                        className="h-9 text-sm font-mono"
                        placeholder="3004.9099"
                      />
                    </SetupField>
                    {fbrEnvironment === 'sandbox' && (
                      <SetupField
                        label="Sandbox scenario ID"
                        htmlFor="fbrScenario"
                        hint="FBR sandbox scenario (e.g. SN001)"
                        className="sm:col-span-2"
                      >
                        <Input
                          id="fbrScenario"
                          value={fbrScenarioId}
                          onChange={(e) => setFbrScenarioId(e.target.value.slice(0, 20))}
                          className="h-9 text-sm font-mono"
                          placeholder="SN001"
                        />
                      </SetupField>
                    )}
                    <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs"
                        disabled={
                          fbrTesting ||
                          (!fbrApiToken.trim() &&
                            !mergePrintTemplate(invoiceSettings.templateConfig).fbr
                              .apiTokenConfigured) ||
                          fbrSellerNtn.replace(/\D/g, '').length < 7
                        }
                        onClick={() => {
                          void (async () => {
                            setFbrTesting(true);
                            try {
                              const result = await api.testFbrConnection({
                                environment: fbrEnvironment,
                                apiToken: fbrApiToken.trim(),
                                sellerNTNCNIC: fbrSellerNtn.replace(/\D/g, ''),
                                sellerProvince: fbrProvince.trim() || 'Punjab',
                                scenarioId: fbrScenarioId.trim() || 'SN001',
                              });
                              toast({
                                title: 'FBR connection OK',
                                description:
                                  result.message ||
                                  `Gateway reachable (${result.environment || fbrEnvironment}).`,
                              });
                            } catch (err) {
                              toast({
                                title: 'FBR connection failed',
                                description: getErrorMessage(err, 'Check token, NTN, and internet'),
                                variant: 'destructive',
                              });
                            } finally {
                              setFbrTesting(false);
                            }
                          })();
                        }}
                      >
                        {fbrTesting ? (
                          <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <PlugZap className="mr-1 h-3.5 w-3.5" />
                        )}
                        Test connection
                      </Button>
                      <p className="text-[10px] text-muted-foreground">
                        Uses the token/NTN above (save not required). Does not create a sale.
                      </p>
                    </div>
                    <p className="text-[10px] text-muted-foreground sm:col-span-2">
                      Bills always save locally. When FBR is on and token/NTN are filled, each sale is
                      posted to FBR; the receipt prints the real FBR invoice number and QR. Retry from
                      Sales if a post was pending or failed.
                    </p>
                  </div>
                )}
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-border/60 pt-2.5">
                <div className="min-w-0">
                  <Label
                    htmlFor="discountDefault"
                    className="text-xs font-semibold text-foreground cursor-pointer"
                  >
                    Default line discount (%)
                  </Label>
                  <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground line-clamp-1">
                    {discountDefault.trim() && Number(discountDefault) > 0
                      ? `New POS lines start with ${discountDefault.trim()}% — editable per item.`
                      : 'Optional — leave blank for no automatic discount.'}
                  </p>
                  {fieldErrors.discountDefault ? (
                    <p className="mt-0.5 text-[10px] leading-snug text-destructive">
                      {fieldErrors.discountDefault}
                    </p>
                  ) : null}
                </div>
                <div className="relative w-[88px] shrink-0">
                  <Input
                    id="discountDefault"
                    type="number"
                    min={0}
                    max={100}
                    step="0.01"
                    value={discountDefault}
                    onChange={(e) => setDiscountDefault(e.target.value)}
                    className="h-8 pr-7 text-sm tabular-nums"
                    placeholder="None"
                    title="Optional prefill on each new POS line. Leave blank for no automatic discount. Purchases still use bill-level discount."
                  />
                  <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                    %
                  </span>
                </div>
              </div>
            </SetupPanel>

            <SetupPanel title="Stock alerts" description="Warnings on the dashboard and in Products.">
              <div
                className={
                  batchLockedOn || showBatchExpiry
                    ? 'grid grid-cols-1 gap-3 sm:grid-cols-2'
                    : 'grid grid-cols-1 gap-3'
                }
              >
                <SetupField
                  label="Default reorder level"
                  htmlFor="lowStockThreshold"
                  hint="Used for new items only — pack items = packs; plain items = pieces. Change each product in Products if needed"
                  error={fieldErrors.lowStock}
                >
                  <div className="relative w-full max-w-[180px]">
                    <Input
                      id="lowStockThreshold"
                      type="number"
                      min={SETTINGS_FIELD_LIMITS.lowStockMin}
                      max={SETTINGS_FIELD_LIMITS.lowStockMax}
                      value={lowStockThreshold}
                      onChange={(e) => setLowStockThreshold(e.target.value)}
                      className="h-9 w-full pr-14 text-sm"
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                      units
                    </span>
                  </div>
                </SetupField>
                {(batchLockedOn || showBatchExpiry) && (
                  <SetupField
                    label="Expiry warning (days)"
                    htmlFor="expiryWarnDays"
                    hint="Highlight items expiring within this many days"
                    error={fieldErrors.expiry}
                  >
                    <div className="relative w-full max-w-[180px]">
                      <Input
                        id="expiryWarnDays"
                        type="number"
                        min={SETTINGS_FIELD_LIMITS.expiryMin}
                        max={SETTINGS_FIELD_LIMITS.expiryMax}
                        value={expiryWarnDays}
                        onChange={(e) => setExpiryWarnDays(e.target.value)}
                        className="h-9 w-full pr-12 text-sm"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                        days
                      </span>
                    </div>
                  </SetupField>
                )}
              </div>
            </SetupPanel>

            {(batchLockedOn || showBatchExpiry) && (
              <SetupPanel
                title="Manager override"
                description="PIN allows selling expired or missing-expiry items at POS — logged in audit."
              >
                <div className="space-y-2.5">
                  <SetupField
                    label="Manager PIN"
                    htmlFor="managerPin"
                    hint={
                      managerPinConfigured
                        ? 'PIN is set. Enter a new PIN to change it, or check Remove below.'
                        : 'Optional — 4–6 digits for pharmacy override at checkout'
                    }
                  >
                    <div className="max-w-[200px]">
                      <PasswordInput
                        id="managerPin"
                        inputMode="numeric"
                        autoComplete="new-password"
                        maxLength={6}
                        value={managerPin}
                        onChange={(e) => setManagerPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder={managerPinConfigured ? 'New PIN (optional)' : '4–6 digits'}
                        className="h-9 font-mono tracking-widest"
                        toggleLabel="Show PIN"
                      />
                    </div>
                  </SetupField>
                  {managerPinConfigured && (
                    <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
                      <Checkbox
                        checked={clearManagerPin}
                        onCheckedChange={(v) => setClearManagerPin(v === true)}
                      />
                      <span>Remove manager PIN</span>
                    </label>
                  )}
                </div>
              </SetupPanel>
            )}
          </form>

          <aside className="min-w-0 w-full space-y-2 lg:sticky lg:top-0 lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto">
            <SoftwareInfoCard />
            <NetworkPcCard />
            {isDesktop && <LicenseInfoCard />}
            {!isDesktop && (
              <p className="px-1 text-[10px] text-muted-foreground">
                License tools appear in the installed desktop app.
              </p>
            )}
          </aside>
        </div>
      </PageScroll>
    </PageShell>
  );
}
