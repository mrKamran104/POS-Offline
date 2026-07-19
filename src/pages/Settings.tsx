import { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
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
import { Save, Loader2, Settings } from 'lucide-react';
import { LicenseInfoCard } from '@/components/LicenseInfoCard';
import { SoftwareInfoCard } from '@/components/SoftwareInfoCard';
import { isDesktopApp } from '@/lib/isDesktop';
import { PageShell, PageScroll } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { cn } from '@/lib/utils';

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
      <Label className="text-xs font-semibold text-foreground/80">{label}</Label>
      {children}
      {hint ? <p className="text-[10px] text-muted-foreground">{hint}</p> : null}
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
  const [saving, setSaving] = useState(false);
  const isDesktop = isDesktopApp();

  useEffect(() => {
    if (!invoiceLoading) {
      const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
      setCurrencySymbol(tpl.currencySymbol || 'Rs');
      setTimezone(tpl.timezone || 'Asia/Karachi');
      setLowStockThreshold(String(tpl.lowStockThreshold));
      setEnableDayClose(tpl.enableDayClose);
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
      const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
      await updateInvoice({
        templateConfig: {
          ...tpl,
          currencySymbol: currencySymbol.trim() || 'Rs',
          timezone: timezone || 'Asia/Karachi',
          lowStockThreshold: parsedThreshold,
          enableDayClose,
        },
      });
      setLowStockThreshold(String(parsedThreshold));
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

  return (
    <PageShell fillViewport>
      <PageTitleBar
        title="Shop Settings"
        icon={Settings}
        subtitle="Currency, timezone, features, inventory, software & license"
        actions={
          <Button type="submit" form="shop-settings-form" size="sm" disabled={saving} className="h-8">
            {saving ? (
              <>
                <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                Saving…
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5 mr-1.5" />
                Save
              </>
            )}
          </Button>
        }
      />

      <PageScroll>
        <form id="shop-settings-form" onSubmit={handleSubmit} className="space-y-3 pb-4 pt-1">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <Panel title="Currency">
              <Field
                label="Currency symbol"
                hint={`e.g. Rs, PKR, ₨ — preview: ${currencySymbol.trim() || 'Rs'} 1,250.00`}
              >
                <Input
                  id="currencySymbol"
                  value={currencySymbol}
                  onChange={(e) => setCurrencySymbol(e.target.value)}
                  placeholder="Rs"
                  maxLength={8}
                  className="h-8 max-w-[140px] text-sm"
                />
              </Field>
            </Panel>

            <Panel title="Timezone">
              <Field
                label="Shop timezone"
                hint={`Current shop time: ${getShopNowPreview(timezone)}`}
              >
                <Select value={timezone} onValueChange={setTimezone}>
                  <SelectTrigger id="timezone" className="h-8 text-sm">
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
            </Panel>

            <Panel title="Inventory alerts">
              <Field
                label="Alert when stock is below (units)"
                hint={`Stock from 1 to ${Math.max(0, thresholdNum - 1)} shows as low stock.`}
              >
                <Input
                  id="lowStockThreshold"
                  type="number"
                  min={1}
                  max={9999}
                  value={lowStockThreshold}
                  onChange={(e) => setLowStockThreshold(e.target.value)}
                  className="h-8 max-w-[140px] text-sm"
                />
              </Field>
            </Panel>
          </div>

          <Panel title="Shop features">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <Label htmlFor="enableDayClose" className="text-xs font-semibold text-foreground/80">
                  Day Close
                </Label>
                <p className="text-[10px] text-muted-foreground mt-0.5">
                  End-of-day cash count &amp; summary. Turn off to hide from menu and POS.
                </p>
              </div>
              <Switch
                id="enableDayClose"
                checked={enableDayClose}
                onCheckedChange={setEnableDayClose}
              />
            </div>
          </Panel>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            <SoftwareInfoCard />
            {isDesktop && <LicenseInfoCard />}
          </div>
        </form>
      </PageScroll>
    </PageShell>
  );
}
