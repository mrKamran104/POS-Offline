import { useState, useEffect, useMemo } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { mergePrintTemplate, DEFAULT_LOW_STOCK_THRESHOLD } from '@/lib/print/types';
import { getShopNowPreview, TIMEZONE_OPTIONS } from '@/lib/shopLocale';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Save, Loader2, Settings, LayoutTemplate } from 'lucide-react';
import { LicenseInfoCard } from '@/components/LicenseInfoCard';
import { SoftwareInfoCard } from '@/components/SoftwareInfoCard';
import { isDesktopApp } from '@/lib/isDesktop';
import { PageShell, PageScroll } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { cn } from '@/lib/utils';

const CURRENCY_PRESETS = ['Rs', 'PKR', 'AED', 'SAR', 'USD'] as const;

function Panel({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('rounded-md border border-border bg-card overflow-hidden', className)}>
      <div className="border-b border-primary/15 bg-primary/[0.06] px-3 py-1.5">
        <h2 className="text-xs font-bold uppercase tracking-wide text-primary">{title}</h2>
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

function Field({
  label,
  children,
  hint,
  className,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-1 min-w-0', className)}>
      <Label className="text-[11px] font-semibold text-foreground/80">{label}</Label>
      {children}
      {hint ? <p className="text-[10px] leading-snug text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function ToggleRow({
  id,
  label,
  hint,
  checked,
  onCheckedChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 border-b border-border/60 last:border-0 last:pb-0 first:pt-0">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-xs font-semibold text-foreground cursor-pointer">
          {label}
        </Label>
        {hint ? (
          <p className="mt-0.5 text-[10px] leading-snug text-muted-foreground">{hint}</p>
        ) : null}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} className="mt-0.5 shrink-0" />
    </div>
  );
}

export default function SettingsPage() {
  const { isAdmin, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const { settings: invoiceSettings, loading: invoiceLoading, updateSettings: updateInvoice } =
    useInvoiceSettings();
  const [currencySymbol, setCurrencySymbol] = useState('Rs');
  const [timezone, setTimezone] = useState('Asia/Karachi');
  const [lowStockThreshold, setLowStockThreshold] = useState(String(DEFAULT_LOW_STOCK_THRESHOLD));
  const [enableDayClose, setEnableDayClose] = useState(true);
  const [taxEnabled, setTaxEnabled] = useState(false);
  const [taxRatePercent, setTaxRatePercent] = useState('0');
  const [taxLabel, setTaxLabel] = useState('VAT');
  const [expiryWarnDays, setExpiryWarnDays] = useState('30');
  const [saving, setSaving] = useState(false);
  const isDesktop = isDesktopApp();

  const savedSnapshot = useMemo(() => {
    if (invoiceLoading) return null;
    const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
    return {
      currencySymbol: tpl.currencySymbol || 'Rs',
      timezone: tpl.timezone || 'Asia/Karachi',
      lowStockThreshold: String(tpl.lowStockThreshold),
      enableDayClose: tpl.enableDayClose,
      taxEnabled: tpl.taxEnabled,
      taxRatePercent: String(tpl.taxRatePercent),
      taxLabel: tpl.taxLabel || 'VAT',
      expiryWarnDays: String(tpl.expiryWarnDays),
    };
  }, [invoiceLoading, invoiceSettings]);

  const isDirty = useMemo(() => {
    if (!savedSnapshot) return false;
    return (
      currencySymbol.trim() !== savedSnapshot.currencySymbol ||
      timezone !== savedSnapshot.timezone ||
      lowStockThreshold !== savedSnapshot.lowStockThreshold ||
      enableDayClose !== savedSnapshot.enableDayClose ||
      taxEnabled !== savedSnapshot.taxEnabled ||
      (taxEnabled ? taxRatePercent : '0') !==
        (savedSnapshot.taxEnabled ? savedSnapshot.taxRatePercent : '0') ||
      (taxLabel.trim() || 'VAT') !== savedSnapshot.taxLabel ||
      expiryWarnDays !== savedSnapshot.expiryWarnDays
    );
  }, [
    savedSnapshot,
    currencySymbol,
    timezone,
    lowStockThreshold,
    enableDayClose,
    taxEnabled,
    taxRatePercent,
    taxLabel,
    expiryWarnDays,
  ]);

  useEffect(() => {
    if (!invoiceLoading) {
      const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
      setCurrencySymbol(tpl.currencySymbol || 'Rs');
      setTimezone(tpl.timezone || 'Asia/Karachi');
      setLowStockThreshold(String(tpl.lowStockThreshold));
      setEnableDayClose(tpl.enableDayClose);
      setTaxEnabled(tpl.taxEnabled);
      setTaxRatePercent(String(tpl.taxRatePercent));
      setTaxLabel(tpl.taxLabel || 'VAT');
      setExpiryWarnDays(String(tpl.expiryWarnDays));
    }
  }, [invoiceLoading, invoiceSettings]);

  if (!authLoading && !isAdmin) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const parsedThreshold = Math.min(
        9999,
        Math.max(1, Math.floor(Number(lowStockThreshold)) || DEFAULT_LOW_STOCK_THRESHOLD)
      );
      const parsedTaxRate = Math.min(100, Math.max(0, Number(taxRatePercent) || 0));
      const parsedExpiryWarn = Math.min(3650, Math.max(0, Math.floor(Number(expiryWarnDays) || 30)));
      const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
      await updateInvoice({
        templateConfig: {
          ...tpl,
          currencySymbol: currencySymbol.trim() || 'Rs',
          timezone: timezone || 'Asia/Karachi',
          lowStockThreshold: parsedThreshold,
          enableDayClose,
          taxEnabled,
          taxRatePercent: taxEnabled ? parsedTaxRate : 0,
          taxLabel: taxLabel.trim() || 'VAT',
          expiryWarnDays: parsedExpiryWarn,
        },
      });
      setLowStockThreshold(String(parsedThreshold));
      setTaxRatePercent(String(taxEnabled ? parsedTaxRate : 0));
      setExpiryWarnDays(String(parsedExpiryWarn));
      toast({ title: 'Settings saved' });
    } catch {
      toast({ title: 'Failed to save settings', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || invoiceLoading) {
    return (
      <PageShell fillViewport>
        <div className="flex flex-1 items-center justify-center min-h-[400px]">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      </PageShell>
    );
  }

  const thresholdNum = Number(lowStockThreshold) || DEFAULT_LOW_STOCK_THRESHOLD;
  const sym = currencySymbol.trim() || 'Rs';
  const taxPreviewRate = taxEnabled ? Math.min(100, Math.max(0, Number(taxRatePercent) || 0)) : 0;
  const taxPreviewAmount =
    taxPreviewRate > 0 ? Math.round(((1000 * taxPreviewRate) / 100) * 100) / 100 : 0;

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Settings"
        icon={Settings}
        subtitle="Admin setup · locale · sales · inventory alerts"
        notice={
          isDirty ? (
            <p className="text-[11px] text-amber-700 dark:text-amber-400">
              Unsaved changes — click Save to apply.
            </p>
          ) : undefined
        }
        actions={
          <>
            <Button type="button" variant="outline" size="sm" className="h-8" asChild>
              <Link to="/templates">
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
        <form id="shop-settings-form" onSubmit={handleSubmit} className="pt-2 pb-3">
          <div className="grid grid-cols-1 gap-2 xl:grid-cols-[minmax(0,1fr)_minmax(280px,0.9fr)] xl:items-start">
            <div className="min-w-0 space-y-2">
              <Panel title="Locale">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Field label="Currency symbol" hint={`Preview: ${sym} 1,250.00`}>
                    <Input
                      id="currencySymbol"
                      value={currencySymbol}
                      onChange={(e) => setCurrencySymbol(e.target.value)}
                      placeholder="Rs"
                      maxLength={8}
                      className="h-9 text-sm"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {CURRENCY_PRESETS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCurrencySymbol(c)}
                          className={cn(
                            'border px-2 py-0.5 text-[10px] font-semibold transition-colors',
                            sym === c
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-border text-muted-foreground hover:border-primary/40 hover:text-foreground'
                          )}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </Field>

                  <Field
                    label="Shop timezone"
                    hint={`Now: ${getShopNowPreview(timezone)} · day close & report ranges`}
                  >
                    <Select value={timezone} onValueChange={setTimezone}>
                      <SelectTrigger id="timezone" className="h-9 text-sm">
                        <SelectValue placeholder="Select timezone" />
                      </SelectTrigger>
                      <SelectContent>
                        {TIMEZONE_OPTIONS.map((tz) => (
                          <SelectItem key={tz.value} value={tz.value}>
                            {tz.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                </div>
              </Panel>

              <Panel title="Sales">
                <div>
                  <ToggleRow
                    id="enableDayClose"
                    label="Day Close"
                    hint="Cash count & daily summary. Off hides Day Close from menu and POS."
                    checked={enableDayClose}
                    onCheckedChange={setEnableDayClose}
                  />
                  <ToggleRow
                    id="taxEnabled"
                    label="Tax on bills"
                    hint="Exclusive % on (subtotal − discount). Receipt becomes TAX INVOICE when tax > 0."
                    checked={taxEnabled}
                    onCheckedChange={setTaxEnabled}
                  />
                </div>

                {taxEnabled && (
                  <div className="mt-2.5 grid grid-cols-1 gap-2.5 border-t border-border/60 pt-2.5 sm:grid-cols-2">
                    <Field label="Rate (%)">
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        step="0.01"
                        value={taxRatePercent}
                        onChange={(e) => setTaxRatePercent(e.target.value)}
                        className="h-9 text-sm"
                        placeholder="15"
                      />
                    </Field>
                    <Field label="Label on receipt">
                      <Input
                        value={taxLabel}
                        onChange={(e) => setTaxLabel(e.target.value)}
                        className="h-9 text-sm"
                        placeholder="VAT / GST / Tax"
                        maxLength={20}
                      />
                    </Field>
                    <p className="text-[10px] text-muted-foreground sm:col-span-2">
                      Example: {sym} 1,000 + {taxLabel.trim() || 'VAT'} {taxPreviewRate}% ={' '}
                      <span className="font-semibold text-foreground tabular-nums">
                        {sym}{' '}
                        {(1000 + taxPreviewAmount).toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </span>
                    </p>
                  </div>
                )}
              </Panel>

              <Panel title="Inventory alerts">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Field
                    label="Low stock below (units)"
                    hint={`Qty 1–${Math.max(0, thresholdNum - 1)} counts as low (unless item has its own reorder level).`}
                  >
                    <Input
                      id="lowStockThreshold"
                      type="number"
                      min={1}
                      max={9999}
                      value={lowStockThreshold}
                      onChange={(e) => setLowStockThreshold(e.target.value)}
                      className="h-9 max-w-[140px] text-sm"
                    />
                  </Field>
                  <Field
                    label="Expiry warning (days)"
                    hint="POS warning when selling items within this window (FEFO)."
                  >
                    <Input
                      id="expiryWarnDays"
                      type="number"
                      min={0}
                      max={3650}
                      value={expiryWarnDays}
                      onChange={(e) => setExpiryWarnDays(e.target.value)}
                      className="h-9 max-w-[140px] text-sm"
                    />
                  </Field>
                </div>
              </Panel>
            </div>

            <div className="min-w-0 space-y-2 xl:sticky xl:top-0">
              <SoftwareInfoCard />
              {isDesktop && <LicenseInfoCard />}
              {!isDesktop && (
                <p className="px-1 text-[10px] text-muted-foreground">
                  License tools appear in the installed Payilo POS app.
                </p>
              )}
            </div>
          </div>
        </form>
      </PageScroll>
    </PageShell>
  );
}
