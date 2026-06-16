import { useState, useEffect } from 'react';
import { Navigate, Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { mergePrintTemplate } from '@/lib/print/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { Save, Loader2, Settings, Coins, LayoutTemplate } from 'lucide-react';

export default function SettingsPage() {
  const { isAdmin, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const { settings: invoiceSettings, loading: invoiceLoading, updateSettings: updateInvoice } =
    useInvoiceSettings();
  const [currencySymbol, setCurrencySymbol] = useState('Rs');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!invoiceLoading) {
      const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
      setCurrencySymbol(tpl.currencySymbol || 'Rs');
    }
  }, [invoiceLoading, invoiceSettings]);

  if (!authLoading && !isAdmin) {
    return <Navigate to="/" replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const tpl = mergePrintTemplate(invoiceSettings.templateConfig);
      await updateInvoice({
        templateConfig: { ...tpl, currencySymbol: currencySymbol.trim() || 'Rs' },
      });
      toast({ title: 'Settings saved' });
    } catch {
      toast({ title: 'Failed to save settings', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  if (authLoading || invoiceLoading) {
    return (
      <div className="p-4 md:p-8 flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 max-w-2xl mx-auto">
      <div className="mb-6 md:mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
            <Settings className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-foreground">Settings</h1>
            <p className="text-muted-foreground">Shop preferences and currency</p>
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Coins className="w-5 h-5" />
              General
            </CardTitle>
            <CardDescription>Default for Pakistan shops — receipts and invoices</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 max-w-xs">
              <Label htmlFor="currencySymbol">Currency symbol</Label>
              <Input
                id="currencySymbol"
                value={currencySymbol}
                onChange={(e) => setCurrencySymbol(e.target.value)}
                placeholder="Rs"
                maxLength={8}
              />
              <p className="text-xs text-muted-foreground">
                e.g. Rs, PKR, ₨ — shown on thermal receipts and A4 prints
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="border-dashed">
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

        <div className="flex justify-end">
          <Button type="submit" disabled={saving}>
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
      </form>
    </div>
  );
}
