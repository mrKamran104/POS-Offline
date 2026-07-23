import { useState, useEffect, useMemo, useRef } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { usePermissions } from '@/hooks/usePermissions';
import { mergePrintTemplate, DEFAULT_LOW_STOCK_THRESHOLD } from '@/lib/print/types';
import type { DiscountInputMode } from '@/lib/discount';
import { normalizeDiscountMode } from '@/lib/discount';
import { DEFAULT_CURRENCY, DEFAULT_TIMEZONE } from '@/lib/shopLocale';
import {
  getShopTypeDefaults,
  normalizeShopType,
  type ShopType,
} from '@/lib/shopType';
import { ShopTypeSelect } from '@/components/setup/ShopTypeSelect';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { Save, Loader2, Settings, LayoutTemplate } from 'lucide-react';
import { LicenseInfoCard } from '@/components/LicenseInfoCard';
import { SoftwareInfoCard } from '@/components/SoftwareInfoCard';
import { SetupPanel, SetupField, SetupToggleRow } from '@/components/setup/SetupForm';
import { SetupPageIntro } from '@/components/setup/SetupPageIntro';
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
  const {
    settings: invoiceSettings,
    loading: invoiceLoading,
    loadError,
    updateSettings: updateInvoice,
    refetch,
  } = useInvoiceSettings();
  const [shopType, setShopType] = useState<ShopType>('general');
  const [showBatchExpiry, setShowBatchExpiry] = useState(true);
  const [lowStockThreshold, setLowStockThreshold] = useState(String(DEFAULT_LOW_STOCK_THRESHOLD));
  const [enableDayClose, setEnableDayClose] = useState(true);
  const [taxEnabled, setTaxEnabled] = useState(false);
  const [discountMode, setDiscountMode] = useState<DiscountInputMode>('percent');
  const [discountDefault, setDiscountDefault] = useState('');
  const [taxRatePercent, setTaxRatePercent] = useState('0');
  const [taxLabel, setTaxLabel] = useState('VAT');
  const [expiryWarnDays, setExpiryWarnDays] = useState('30');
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
  const allowed = canAccessPage('settings') || canAccessPage('templates');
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
      shopType: normalizeShopType(tpl.shopType),
      showBatchExpiry: tpl.showBatchExpiry,
      lowStockThreshold: String(tpl.lowStockThreshold),
      enableDayClose: tpl.enableDayClose,
      taxEnabled: tpl.taxEnabled,
      discountMode: tpl.discountMode,
      discountDefault: (tpl.discountDefault ?? 0) > 0 ? String(tpl.discountDefault) : '',
      taxRatePercent: String(tpl.taxRatePercent),
      taxLabel: tpl.taxLabel || 'VAT',
      expiryWarnDays: String(tpl.expiryWarnDays),
    };
  }, [invoiceLoading, loadError, invoiceSettings, hydrated]);

  const isDirty = useMemo(() => {
    if (!savedSnapshot) return false;
    const taxRateDirty = taxEnabled
      ? Number(taxRatePercent) !== Number(savedSnapshot.taxRatePercent)
      : false;
    return (
      shopType !== savedSnapshot.shopType ||
      showBatchExpiry !== savedSnapshot.showBatchExpiry ||
      lowStockThreshold !== savedSnapshot.lowStockThreshold ||
      enableDayClose !== savedSnapshot.enableDayClose ||
      taxEnabled !== savedSnapshot.taxEnabled ||
      discountMode !== savedSnapshot.discountMode ||
      (discountDefault.trim() || '') !== (savedSnapshot.discountDefault || '') ||
      taxRateDirty ||
      (taxLabel.trim() || 'VAT') !== savedSnapshot.taxLabel ||
      expiryWarnDays !== savedSnapshot.expiryWarnDays ||
      managerPin.trim() !== '' ||
      clearManagerPin
    );
  }, [
    savedSnapshot,
    shopType,
    showBatchExpiry,
    lowStockThreshold,
    enableDayClose,
    taxEnabled,
    discountMode,
    discountDefault,
    taxRatePercent,
    taxLabel,
    expiryWarnDays,
    managerPin,
    clearManagerPin,
  ]);

  // Hydrate once — never wipe fields while the user is editing.
  useEffect(() => {
    if (invoiceLoading || loadError || !invoiceSettings.id) return;
    if (hydratedRef.current) return;
    const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
    setShopType(normalizeShopType(tpl.shopType));
    setShowBatchExpiry(tpl.showBatchExpiry);
    setLowStockThreshold(String(tpl.lowStockThreshold));
    setEnableDayClose(tpl.enableDayClose);
    setTaxEnabled(tpl.taxEnabled);
    setDiscountMode(normalizeDiscountMode(tpl.discountMode));
    setDiscountDefault((tpl.discountDefault ?? 0) > 0 ? String(tpl.discountDefault) : '');
    setTaxRatePercent(String(tpl.taxRatePercent));
    setTaxLabel(tpl.taxLabel || 'VAT');
    setExpiryWarnDays(String(tpl.expiryWarnDays));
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

  if (!invoiceLoading && templatesOnly) {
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

    if (lowParsed == null || lowParsed < lowStockMin || lowParsed > lowStockMax) {
      nextErrors.lowStock = `Use ${lowStockMin}–${lowStockMax} units`;
    }
    if (expiryParsed == null || expiryParsed < expiryMin || expiryParsed > expiryMax) {
      nextErrors.expiry = `Use ${expiryMin}–${expiryMax} days`;
    }
    if (taxEnabled && (taxParsed == null || taxParsed < taxRateMin || taxParsed > taxRateMax)) {
      nextErrors.taxRate = `Use ${taxRateMin}–${taxRateMax}%`;
    }
    if (discountDefaultParsed == null || discountDefaultParsed < 0) {
      nextErrors.discountDefault = 'Enter a valid number, or leave blank';
    } else if (discountMode === 'percent' && discountDefaultParsed > 100) {
      nextErrors.discountDefault = 'Use 0–100%';
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      toast({ title: 'Fix the highlighted fields', variant: 'destructive' });
      return;
    }

    const parsedDiscountDefault =
      discountMode === 'percent'
        ? Math.min(100, Math.max(0, discountDefaultParsed!))
        : Math.min(1_000_000, Math.max(0, discountDefaultParsed!));
    const parsedThreshold = Math.min(
      SETTINGS_FIELD_LIMITS.lowStockMax,
      Math.max(SETTINGS_FIELD_LIMITS.lowStockMin, Math.floor(lowParsed!))
    );
    const parsedExpiryWarn = Math.min(
      SETTINGS_FIELD_LIMITS.expiryMax,
      Math.max(SETTINGS_FIELD_LIMITS.expiryMin, Math.floor(expiryParsed!))
    );
    const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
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
          shopType: normalizeShopType(shopType),
          showBatchExpiry,
          lowStockThreshold: parsedThreshold,
          enableDayClose,
          taxEnabled,
          discountMode,
          discountDefault: parsedDiscountDefault,
          taxRatePercent: rateToKeep,
          taxLabel: clampedText.taxLabel,
          expiryWarnDays: parsedExpiryWarn,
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
  const currencySymbol =
    mergePrintTemplate(invoiceSettings.templateConfig).currencySymbol || DEFAULT_CURRENCY;

  const handleShopTypeChange = (next: ShopType) => {
    const defaults = getShopTypeDefaults(next);
    setShopType(next);
    setShowBatchExpiry(defaults.showBatchExpiry);
    setExpiryWarnDays(String(defaults.expiryWarnDays));
    setLowStockThreshold(String(defaults.lowStockThreshold));
  };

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
        subtitle="Shop type · sales · stock alerts"
        notice={
          isDirty ? (
            <span className="text-amber-700 dark:text-amber-400">Unsaved changes — click Save to apply.</span>
          ) : undefined
        }
        actions={
          <>
            <Button type="button" variant="outline" size="sm" className="h-8" asChild>
              <Link to="/templates" onClick={confirmLeaveIfDirty}>
                <LayoutTemplate className="mr-1.5 h-3.5 w-3.5" />
                Invoice Setup
              </Link>
            </Button>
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
            <SetupPageIntro>
              Choose your shop type below, then set sales and stock rules. Shop name, logo and bills are in{' '}
              <Link to="/templates" onClick={confirmLeaveIfDirty} className="font-medium text-primary hover:underline">
                Invoice Setup
              </Link>
              . Change these only when you need different rules for sales or stock.
            </SetupPageIntro>

            <SetupPanel title="Shop type" description="Pick your business — adjust batch & expiry below if needed.">
              <div className="space-y-2.5">
                <SetupField label="Business type" htmlFor="shopType" className="gap-2">
                  <ShopTypeSelect id="shopType" value={shopType} onValueChange={handleShopTypeChange} />
                </SetupField>
                <SetupToggleRow
                    id="showBatchExpiry"
                    label="Batch & expiry on items"
                    hint={
                      shopType === 'pharmacy'
                        ? 'On for pharmacy — expired or no-expiry items blocked at POS; soon-to-expire shows FEFO warning'
                        : 'Off by default for retail — turn on to track batch/expiry and block bad sales'
                    }
                    checked={showBatchExpiry}
                    onCheckedChange={setShowBatchExpiry}
                />
              </div>
            </SetupPanel>

            <SetupPanel
              title="Sales"
              description="Checkout rules for POS and bills — day close, tax, discounts, and related options."
            >
              <div>
                <SetupToggleRow
                  id="enableDayClose"
                  label="Day close"
                  hint="Cashier counts the drawer and closes the business day"
                  checked={enableDayClose}
                  onCheckedChange={setEnableDayClose}
                />
                <SetupToggleRow
                  id="taxEnabled"
                  label="Tax on bills"
                  hint="Shows a tax line on printed bills after discount"
                  checked={taxEnabled}
                  onCheckedChange={setTaxEnabled}
                />
              </div>

              {taxEnabled && (
                <div className="mt-2.5 grid grid-cols-1 gap-2.5 border-t border-border/60 pt-2.5 sm:grid-cols-2">
                  <SetupField
                    label="Rate (%)"
                    htmlFor="taxRatePercent"
                    hint="Pakistan GST is often 18% — enter your rate"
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
                    Example: {currencySymbol} 1,000 + {taxLabel.trim() || 'VAT'} {taxPreviewRate}% ={' '}
                    <span className="font-semibold text-foreground tabular-nums">
                      {currencySymbol}{' '}
                      {(1000 + taxPreviewAmount).toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </p>
                </div>
              )}

              <div className="mt-2.5 border-t border-border/60 pt-2.5">
                <SetupField
                  label="Discount input"
                  hint="How cashiers type discount on POS, quotations, and purchases. The bill always stores the final money amount."
                >
                  <div
                    role="radiogroup"
                    aria-label="Discount input mode"
                    className="mt-0.5 grid grid-cols-1 gap-2 sm:grid-cols-2"
                  >
                    <button
                      type="button"
                      role="radio"
                      aria-checked={discountMode === 'percent'}
                      onClick={() => setDiscountMode('percent')}
                      className={`rounded-md border px-3 py-2.5 text-left transition-colors ${
                        discountMode === 'percent'
                          ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/30'
                          : 'border-border bg-background hover:bg-muted/40'
                      }`}
                    >
                      <p className="text-xs font-semibold text-foreground">Percent (%)</p>
                      <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
                        Type <span className="font-semibold tabular-nums text-foreground">10</span> for
                        10% off a bill.
                      </p>
                    </button>
                    <button
                      type="button"
                      role="radio"
                      aria-checked={discountMode === 'amount'}
                      onClick={() => setDiscountMode('amount')}
                      className={`rounded-md border px-3 py-2.5 text-left transition-colors ${
                        discountMode === 'amount'
                          ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/30'
                          : 'border-border bg-background hover:bg-muted/40'
                      }`}
                    >
                      <p className="text-xs font-semibold text-foreground">
                        Amount ({currencySymbol})
                      </p>
                      <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">
                        Type <span className="font-semibold tabular-nums text-foreground">50</span> for{' '}
                        {currencySymbol} 50 off a bill.
                      </p>
                    </button>
                  </div>
                </SetupField>
                <div className="mt-2.5 flex flex-wrap items-end gap-3">
                  <SetupField
                    label="POS default"
                    htmlFor="discountDefault"
                    hint="Optional prefill on new bills. Leave blank so the cashier starts at zero and types their own."
                    error={fieldErrors.discountDefault}
                    className="w-full max-w-[160px]"
                  >
                    <div className="relative">
                      <Input
                        id="discountDefault"
                        type="number"
                        min={0}
                        max={discountMode === 'percent' ? 100 : undefined}
                        step={discountMode === 'percent' ? '0.01' : '1'}
                        value={discountDefault}
                        onChange={(e) => setDiscountDefault(e.target.value)}
                        className="h-9 pr-10 text-sm"
                        placeholder="None"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                        {discountMode === 'percent' ? '%' : currencySymbol}
                      </span>
                    </div>
                  </SetupField>
                  <p className="pb-2 text-[10px] leading-snug text-muted-foreground">
                    {discountDefault.trim() && Number(discountDefault) > 0
                      ? `New POS bills start with ${discountDefault.trim()}${discountMode === 'percent' ? '%' : ` ${currencySymbol}`} — editable per sale.`
                      : 'No automatic discount — cashier enters it when needed.'}
                  </p>
                </div>
              </div>
            </SetupPanel>

            <SetupPanel title="Stock alerts" description="Warnings on the dashboard and in Products.">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <SetupField
                  label="Default reorder level"
                  htmlFor="lowStockThreshold"
                  hint="Used for new items only — change each product in Products if needed"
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
              </div>
            </SetupPanel>

            {showBatchExpiry && (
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
                    <Input
                      id="managerPin"
                      type="password"
                      inputMode="numeric"
                      autoComplete="new-password"
                      maxLength={6}
                      value={managerPin}
                      onChange={(e) => setManagerPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder={managerPinConfigured ? 'New PIN (optional)' : '4–6 digits'}
                      className="h-9 max-w-[200px] font-mono tracking-widest"
                    />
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
            {isDesktop && <LicenseInfoCard />}
            {!isDesktop && (
              <p className="px-1 text-[10px] text-muted-foreground">
                License tools appear in the installed Payilo POS app.
              </p>
            )}
          </aside>
        </div>
      </PageScroll>
    </PageShell>
  );
}
