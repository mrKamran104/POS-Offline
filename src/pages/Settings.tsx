import { useState, useEffect } from 'react';
import { Navigate, Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { mergePrintTemplate, DEFAULT_LOW_STOCK_THRESHOLD } from '@/lib/print/types';
import { getShopNowPreview, TIMEZONE_OPTIONS } from '@/lib/shopLocale';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Save, Loader2, Coins, Clock, LayoutTemplate, Package } from 'lucide-react';
import { LicenseInfoCard } from '@/components/LicenseInfoCard';
import { SoftwareInfoCard } from '@/components/SoftwareInfoCard';
import { isDesktopApp } from '@/lib/isDesktop';
import { PageShell, PageScroll } from '@/components/PageShell';

export default function SettingsPage() {
  const { isAdmin, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const { settings: invoiceSettings, loading: invoiceLoading, updateSettings: updateInvoice } =
    useInvoiceSettings();
  const [currencySymbol, setCurrencySymbol] = useState('Rs');
  const [timezone, setTimezone] = useState('Asia/Karachi');
  const [lowStockThreshold, setLowStockThreshold] = useState(String(DEFAULT_LOW_STOCK_THRESHOLD));
  const [saving, setSaving] = useState(false);
  const isDesktop = isDesktopApp();

  useEffect(() => {
    if (!invoiceLoading) {
      const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
      setCurrencySymbol(tpl.currencySymbol || 'Rs');
      setTimezone(tpl.timezone || 'Asia/Karachi');
      setLowStockThreshold(String(tpl.lowStockThreshold));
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

  return (
    <PageShell fillViewport>
      <div className="mb-4 shrink-0 flex flex-col md:flex-row md:items-center justify-between gap-4 md:mb-5">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">Settings</h1>
          <p className="text-muted-foreground mt-1">
            Currency, inventory alerts, software info & license
          </p>
        </div>
        <Button type="submit" form="shop-settings-form" disabled={saving}>
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              Saving...
            </>
          ) : (
            <>
              <Save className="w-4 h-4 mr-2" />
              Save settings
            </>
          )}
        </Button>
      </div>

      <PageScroll>
      <form id="shop-settings-form" onSubmit={handleSubmit} className="space-y-6 pb-4">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          <Card className="h-full shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Coins className="w-5 h-5 text-primary" />
                Currency
              </CardTitle>
              <CardDescription>Shown on POS, products, invoices, and all prints</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="currencySymbol">Currency symbol</Label>
                <Input
                  id="currencySymbol"
                  value={currencySymbol}
                  onChange={(e) => setCurrencySymbol(e.target.value)}
                  placeholder="Rs"
                  maxLength={8}
                  className="max-w-[140px]"
                />
                <p className="text-xs text-muted-foreground">
                  e.g. Rs, PKR, ₨ — preview: {currencySymbol.trim() || 'Rs'} 1,250.00
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="h-full shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-primary" />
                Timezone
              </CardTitle>
              <CardDescription>Invoice dates, dashboard &quot;today&quot;, analytics</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="timezone">Shop timezone</Label>
                <Select value={timezone} onValueChange={setTimezone}>
                  <SelectTrigger id="timezone">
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
                <p className="text-xs text-muted-foreground rounded-lg bg-muted/50 p-3">
                  Current shop time: <strong>{getShopNowPreview(timezone)}</strong>
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="h-full shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Package className="w-5 h-5 text-primary" />
                Inventory alerts
              </CardTitle>
              <CardDescription>Low-stock warnings on POS, Products, Dashboard & Analytics</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="lowStockThreshold">Alert when stock is below (units)</Label>
                <Input
                  id="lowStockThreshold"
                  type="number"
                  min={1}
                  max={9999}
                  value={lowStockThreshold}
                  onChange={(e) => setLowStockThreshold(e.target.value)}
                  className="max-w-[140px]"
                />
                <p className="text-xs text-muted-foreground">
                  Products with stock from 1 to {Math.max(0, (Number(lowStockThreshold) || DEFAULT_LOW_STOCK_THRESHOLD) - 1)} show as low stock.
                </p>
              </div>
            </CardContent>
          </Card>
        </div>

        <SoftwareInfoCard />

        {isDesktop && (
          <LicenseInfoCard />
        )}

        <Card className="border-dashed shadow-sm">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <LayoutTemplate className="w-4 h-4" />
              Print templates
            </CardTitle>
            <CardDescription>Receipt layout, shop name on prints, thermal / A4 design</CardDescription>
          </CardHeader>
          <CardContent>
            <Button type="button" variant="outline" asChild>
              <Link to="/templates">Open Templates</Link>
            </Button>
          </CardContent>
        </Card>
      </form>
      </PageScroll>
    </PageShell>
  );
}
