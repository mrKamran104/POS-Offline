import { useState, useEffect, useMemo, useRef } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { usePermissions } from '@/hooks/usePermissions';
import { mergePrintTemplate, DEFAULT_LOW_STOCK_THRESHOLD } from '@/lib/print/types';
import { DEFAULT_CURRENCY, DEFAULT_TIMEZONE } from '@/lib/shopLocale';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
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
  getLowStockCounterProps,
  getExpiryDaysCounterProps,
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
  } = useInvoiceSettings();
  const [lowStockThreshold, setLowStockThreshold] = useState(String(DEFAULT_LOW_STOCK_THRESHOLD));
  const [enableDayClose, setEnableDayClose] = useState(true);
  const [taxEnabled, setTaxEnabled] = useState(false);
  const [taxRatePercent, setTaxRatePercent] = useState('0');
  const [taxLabel, setTaxLabel] = useState('VAT');
  const [expiryWarnDays, setExpiryWarnDays] = useState('30');
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ lowStock?: string; expiry?: string; taxRate?: string }>(
    {}
  );
  const [hydrated, setHydrated] = useState(false);
  const hydratedRef = useRef(false);
  const isDesktop = isDesktopApp();
  const allowed = canAccessPage('settings') || canAccessPage('templates');
  const templatesOnly = canAccessPage('templates') && !canAccessPage('settings');

  const savedSnapshot = useMemo(() => {
    if (invoiceLoading || loadError || !invoiceSettings.id || !hydrated) return null;
    const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
    return {
      lowStockThreshold: String(tpl.lowStockThreshold),
      enableDayClose: tpl.enableDayClose,
      taxEnabled: tpl.taxEnabled,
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
      lowStockThreshold !== savedSnapshot.lowStockThreshold ||
      enableDayClose !== savedSnapshot.enableDayClose ||
      taxEnabled !== savedSnapshot.taxEnabled ||
      taxRateDirty ||
      (taxLabel.trim() || 'VAT') !== savedSnapshot.taxLabel ||
      expiryWarnDays !== savedSnapshot.expiryWarnDays
    );
  }, [
    savedSnapshot,
    lowStockThreshold,
    enableDayClose,
    taxEnabled,
    taxRatePercent,
    taxLabel,
    expiryWarnDays,
  ]);

  // Hydrate once — never wipe fields while the user is editing.
  useEffect(() => {
    if (invoiceLoading || loadError || !invoiceSettings.id) return;
    if (hydratedRef.current) return;
    const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
    setLowStockThreshold(String(tpl.lowStockThreshold));
    setEnableDayClose(tpl.enableDayClose);
    setTaxEnabled(tpl.taxEnabled);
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
    return <Navigate to="/" replace />;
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
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      toast({ title: 'Fix the highlighted fields', variant: 'destructive' });
      return;
    }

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
          lowStockThreshold: parsedThreshold,
          enableDayClose,
          taxEnabled,
          taxRatePercent: rateToKeep,
          taxLabel: clampedText.taxLabel,
          expiryWarnDays: parsedExpiryWarn,
        },
      });
      setTaxLabel(clampedText.taxLabel);
      setLowStockThreshold(String(parsedThreshold));
      setTaxRatePercent(String(rateToKeep));
      setExpiryWarnDays(String(parsedExpiryWarn));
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
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
          <p>Settings failed to load. Try again.</p>
        </div>
      </PageShell>
    );
  }

  const taxPreviewRate = taxEnabled
    ? Math.min(SETTINGS_FIELD_LIMITS.taxRateMax, Math.max(SETTINGS_FIELD_LIMITS.taxRateMin, Number(taxRatePercent) || 0))
    : 0;
  const taxPreviewAmount =
    taxPreviewRate > 0 ? Math.round(((1000 * taxPreviewRate) / 100) * 100) / 100 : 0;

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
        subtitle="Day close, tax & stock alerts"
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
              Shop name, logo and bill layout are in{' '}
              <Link to="/templates" onClick={confirmLeaveIfDirty} className="font-medium text-primary hover:underline">
                Invoice Setup
              </Link>
              . Change these only when you need different rules for sales or stock.
            </SetupPageIntro>

            <SetupPanel title="Sales" description="Billing and end-of-day cash count.">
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
                    Example: {DEFAULT_CURRENCY} 1,000 + {taxLabel.trim() || 'VAT'} {taxPreviewRate}% ={' '}
                    <span className="font-semibold text-foreground tabular-nums">
                      {DEFAULT_CURRENCY}{' '}
                      {(1000 + taxPreviewAmount).toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </p>
                </div>
              )}
            </SetupPanel>

            <SetupPanel title="Stock alerts" description="Warnings on the dashboard and in Products.">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <SetupField
                  label="Default reorder level"
                  htmlFor="lowStockThreshold"
                  hint="Used for new items only — change each product in Products if needed"
                  error={fieldErrors.lowStock}
                  {...getLowStockCounterProps(lowStockThreshold)}
                >
                  <Input
                    id="lowStockThreshold"
                    type="number"
                    min={SETTINGS_FIELD_LIMITS.lowStockMin}
                    max={SETTINGS_FIELD_LIMITS.lowStockMax}
                    value={lowStockThreshold}
                    onChange={(e) => setLowStockThreshold(e.target.value)}
                    className="h-9 max-w-[140px] text-sm"
                  />
                </SetupField>
                <SetupField
                  label="Expiry warning (days)"
                  htmlFor="expiryWarnDays"
                  hint="Highlight items expiring within this many days"
                  error={fieldErrors.expiry}
                  {...getExpiryDaysCounterProps(expiryWarnDays)}
                >
                  <Input
                    id="expiryWarnDays"
                    type="number"
                    min={SETTINGS_FIELD_LIMITS.expiryMin}
                    max={SETTINGS_FIELD_LIMITS.expiryMax}
                    value={expiryWarnDays}
                    onChange={(e) => setExpiryWarnDays(e.target.value)}
                    className="h-9 max-w-[140px] text-sm"
                  />
                </SetupField>
              </div>
            </SetupPanel>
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
