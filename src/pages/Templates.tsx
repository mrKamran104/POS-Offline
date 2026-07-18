import { useState, useEffect, useMemo } from 'react';
import { Navigate, Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { useAboutSettings } from '@/hooks/useAboutSettings';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/use-toast';
import { Save, Loader2, Receipt, FileText, BarChart3, Printer, ImageIcon, Store } from 'lucide-react';
import { Invoice } from '@/types/pos';
import {
  DEFAULT_PRINT_TEMPLATE,
  mergePrintTemplate,
  PrintTemplateConfig,
  renderA4InvoiceHtml,
  renderA4ReportHtml,
  renderThermalReceiptHtml,
  printThermalReceipt,
} from '@/lib/print';
import { PrintPreviewFrame } from '@/components/PrintPreviewFrame';

type TemplateTab = 'thermal' | 'a4' | 'report';

const SAMPLE_INVOICE: Invoice = {
  id: 'preview',
  invoiceNumber: 'INV-000042',
  customerName: 'Walk-in Customer',
  items: [
    { productId: '1', productName: 'Premium Basmati Rice 5kg', quantity: 2, costPrice: 800, sellingPrice: 950, total: 1900 },
    { productId: '2', productName: 'Cooking Oil 1L', quantity: 1, costPrice: 420, sellingPrice: 480, total: 480 },
    { productId: '3', productName: 'Tea Pack', quantity: 3, costPrice: 120, sellingPrice: 150, total: 450 },
  ],
  subtotal: 2830,
  discount: 130,
  total: 2700,
  profit: 510,
  createdAt: new Date().toISOString(),
};

function ToggleRow({
  label,
  hint,
  checked,
  onCheckedChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
      <div className="min-w-0">
        <Label className="text-sm font-normal">{label}</Label>
        {hint ? <p className="text-xs text-muted-foreground mt-0.5">{hint}</p> : null}
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </div>
  );
}

export default function Templates() {
  const { isAdmin, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const { settings, loading, updateSettings } = useInvoiceSettings();
  const { settings: aboutSettings, loading: aboutLoading, updateSettings: updateAbout } = useAboutSettings();

  const [companyForm, setCompanyForm] = useState({
    companyName: '',
    address: '',
    phone: '',
    email: '',
    footerText: '',
  });
  const [logoUrl, setLogoUrl] = useState('');
  const [templateForm, setTemplateForm] = useState<PrintTemplateConfig>(DEFAULT_PRINT_TEMPLATE);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<TemplateTab>('thermal');

  useEffect(() => {
    if (!loading) {
      setCompanyForm({
        companyName: settings.companyName,
        address: settings.address,
        phone: settings.phone,
        email: settings.email,
        footerText: settings.footerText,
      });
      setTemplateForm(mergePrintTemplate(settings.templateConfig));
    }
  }, [loading, settings]);

  useEffect(() => {
    if (!aboutLoading) {
      setLogoUrl(aboutSettings.logoUrl || '');
    }
  }, [aboutLoading, aboutSettings.logoUrl]);

  const previewSettings = useMemo(
    () => ({
      ...settings,
      ...companyForm,
      templateConfig: templateForm,
    }),
    [settings, companyForm, templateForm]
  );

  const previewLogo = logoUrl.trim() || null;

  const thermalHtml = useMemo(
    () => renderThermalReceiptHtml(SAMPLE_INVOICE, previewSettings, previewLogo),
    [previewSettings, previewLogo]
  );
  const a4Html = useMemo(
    () => renderA4InvoiceHtml(SAMPLE_INVOICE, previewSettings, previewLogo),
    [previewSettings, previewLogo]
  );
  const reportHtml = useMemo(
    () =>
      renderA4ReportHtml(
        {
          periodLabel: '01 Jun 2026 — 30 Jun 2026',
          generatedAt: new Date().toLocaleString(),
          grossRevenue: 125000,
          totalRevenue: 118500,
          totalProfit: 34200,
          totalRefunds: 6500,
          totalTransactions: 248,
          totalReturns: 12,
          itemsSold: 892,
          invoices: [
            { invoiceNumber: 'INV-000041', date: '02 Jun 2026', customerName: 'Ali Khan', itemCount: 5, total: 3200 },
            { invoiceNumber: 'INV-000042', date: '02 Jun 2026', customerName: 'Walk-in', itemCount: 3, total: 2700 },
          ],
          topProducts: [
            { name: 'Basmati Rice 5kg', quantity: 48, revenue: 45600 },
            { name: 'Cooking Oil 1L', quantity: 36, revenue: 17280 },
          ],
        },
        previewSettings,
        previewLogo
      ),
    [previewSettings, previewLogo]
  );

  if (!authLoading && !isAdmin) {
    return <Navigate to="/" replace />;
  }

  if (authLoading || loading || aboutLoading) {
    return (
      <div className="p-8 flex justify-center min-h-[400px] items-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateSettings({
        ...companyForm,
        templateConfig: {
          ...templateForm,
          currencySymbol: mergePrintTemplate(settings.templateConfig).currencySymbol,
          timezone: mergePrintTemplate(settings.templateConfig).timezone,
        },
      });
      if (aboutSettings.id) {
        await updateAbout({ logoUrl: logoUrl.trim() || null });
      }
      toast({ title: 'Templates saved' });
    } catch {
      toast({ title: 'Failed to save', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleTestPrint = () => {
    printThermalReceipt(SAMPLE_INVOICE, previewSettings, previewLogo);
  };

  const updateThermal = (patch: Partial<PrintTemplateConfig['thermal']>) => {
    setTemplateForm((prev) => ({ ...prev, thermal: { ...prev.thermal, ...patch } }));
  };

  const updateA4 = (patch: Partial<PrintTemplateConfig['a4']>) => {
    setTemplateForm((prev) => ({ ...prev, a4: { ...prev.a4, ...patch } }));
  };

  return (
    <div className="md:fixed md:inset-y-0 md:left-64 md:right-0 md:z-0 md:flex md:flex-col md:overflow-hidden md:bg-background">
      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col min-h-0 p-4 md:h-full md:overflow-hidden md:p-6 lg:p-8">
      <div className="mb-4 shrink-0 flex flex-col md:flex-row md:items-center justify-between gap-4 md:mb-5">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">Print Templates</h1>
          <p className="text-muted-foreground mt-1">
            Shop details, logo, and receipt layout — all in one place
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handleTestPrint}>
            <Printer className="w-4 h-4 mr-2" />
            Test thermal print
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
            Save all
          </Button>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 md:grid-cols-2 md:overflow-hidden">
        <div className="min-h-0 min-w-0 space-y-6 md:overflow-y-auto md:pr-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Store className="w-5 h-5" />
                Shop identity
              </CardTitle>
              <CardDescription>Name and contact info shown on every print</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>Shop name</Label>
                <Input
                  value={companyForm.companyName}
                  onChange={(e) => setCompanyForm({ ...companyForm, companyName: e.target.value })}
                  placeholder="Your shop name"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Phone</Label>
                  <Input
                    value={companyForm.phone}
                    onChange={(e) => setCompanyForm({ ...companyForm, phone: e.target.value })}
                    placeholder="03xx-xxxxxxx"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Email</Label>
                  <Input
                    type="email"
                    value={companyForm.email}
                    onChange={(e) => setCompanyForm({ ...companyForm, email: e.target.value })}
                    placeholder="shop@email.com"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Address</Label>
                <Textarea
                  rows={2}
                  value={companyForm.address}
                  onChange={(e) => setCompanyForm({ ...companyForm, address: e.target.value })}
                  placeholder="Shop address"
                />
              </div>
              <Separator />
              <div className="space-y-2">
                <Label className="flex items-center gap-2">
                  <ImageIcon className="w-4 h-4" />
                  Logo URL
                </Label>
                <Input
                  value={logoUrl}
                  onChange={(e) => setLogoUrl(e.target.value)}
                  placeholder="https://yoursite.com/logo.png"
                />
                <p className="text-xs text-muted-foreground">
                  PNG or JPG link. Used on A4 prints; optional on thermal if enabled below.
                </p>
                {previewLogo ? (
                  <div className="rounded-lg border bg-muted/30 p-4 flex justify-center">
                    <img
                      src={previewLogo}
                      alt="Logo preview"
                      className="max-h-16 max-w-full object-contain"
                      onError={(e) => {
                        (e.target as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  </div>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label>Footer notes (returns policy, etc.)</Label>
                <Textarea
                  rows={2}
                  value={companyForm.footerText}
                  onChange={(e) => setCompanyForm({ ...companyForm, footerText: e.target.value })}
                  placeholder="Returns within 7 days with receipt..."
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Currency ({templateForm.currencySymbol}) and timezone —{' '}
                <Link to="/settings" className="text-primary underline">
                  Settings
                </Link>
              </p>
            </CardContent>
          </Card>

          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as TemplateTab)}>
            <TabsList className="grid w-full grid-cols-3">
              <TabsTrigger value="thermal" className="gap-1.5">
                <Receipt className="w-4 h-4" />
                Thermal
              </TabsTrigger>
              <TabsTrigger value="a4" className="gap-1.5">
                <FileText className="w-4 h-4" />
                A4 Invoice
              </TabsTrigger>
              <TabsTrigger value="report" className="gap-1.5">
                <BarChart3 className="w-4 h-4" />
                A4 Report
              </TabsTrigger>
            </TabsList>

            <TabsContent value="thermal" className="mt-4">
              <Card>
                <CardHeader>
                  <CardTitle>Thermal receipt</CardTitle>
                  <CardDescription>58mm / 80mm — POS checkout &amp; reprint. Black &amp; white only.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label>Paper width</Label>
                    <Select
                      value={templateForm.thermal.paperWidth}
                      onValueChange={(v: '58mm' | '80mm') => updateThermal({ paperWidth: v })}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="58mm">58mm (small printer)</SelectItem>
                        <SelectItem value="80mm">80mm (standard)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Receipt title</Label>
                    <Input
                      value={templateForm.thermal.receiptLabel}
                      onChange={(e) => updateThermal({ receiptLabel: e.target.value })}
                      placeholder="SALE RECEIPT"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Header line (optional)</Label>
                    <Input
                      value={templateForm.thermal.headerLine}
                      onChange={(e) => updateThermal({ headerLine: e.target.value })}
                      placeholder="Quality products at best prices"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Thank you message</Label>
                    <Input
                      value={templateForm.thermal.thankYouLine}
                      onChange={(e) => updateThermal({ thankYouLine: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Extra footer line (optional)</Label>
                    <Input
                      value={templateForm.thermal.footerLine}
                      onChange={(e) => updateThermal({ footerLine: e.target.value })}
                      placeholder="WhatsApp: 03xx..."
                    />
                  </div>
                  <Separator />
                  <p className="text-sm font-medium text-muted-foreground">Show on receipt</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <ToggleRow
                      label="Logo"
                      hint="Needs logo URL above"
                      checked={templateForm.thermal.showLogo}
                      onCheckedChange={(c) => updateThermal({ showLogo: c })}
                    />
                    <ToggleRow
                      label="Address"
                      checked={templateForm.thermal.showAddress}
                      onCheckedChange={(c) => updateThermal({ showAddress: c })}
                    />
                    <ToggleRow
                      label="Phone"
                      checked={templateForm.thermal.showPhone}
                      onCheckedChange={(c) => updateThermal({ showPhone: c })}
                    />
                    <ToggleRow
                      label="Email"
                      checked={templateForm.thermal.showEmail}
                      onCheckedChange={(c) => updateThermal({ showEmail: c })}
                    />
                    <ToggleRow
                      label="Customer name"
                      checked={templateForm.thermal.showCustomer}
                      onCheckedChange={(c) => updateThermal({ showCustomer: c })}
                    />
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="a4" className="mt-4">
              <Card>
                <CardHeader>
                  <CardTitle>A4 invoice</CardTitle>
                  <CardDescription>Full-page copy from Invoices page</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label>Document title</Label>
                    <Input
                      value={templateForm.a4.invoiceTitle}
                      onChange={(e) => updateA4({ invoiceTitle: e.target.value })}
                      placeholder="TAX INVOICE"
                    />
                  </div>
                  <ToggleRow
                    label="Show logo"
                    hint="Uses logo URL from Shop identity"
                    checked={templateForm.a4.showLogo}
                    onCheckedChange={(c) => updateA4({ showLogo: c })}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="report" className="mt-4">
              <Card>
                <CardHeader>
                  <CardTitle>A4 sales report</CardTitle>
                  <CardDescription>Printed from Analytics page</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label>Report title</Label>
                    <Input
                      value={templateForm.a4.reportTitle}
                      onChange={(e) => updateA4({ reportTitle: e.target.value })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Report footer</Label>
                    <Textarea
                      rows={2}
                      value={templateForm.a4.reportFooter}
                      onChange={(e) => updateA4({ reportFooter: e.target.value })}
                    />
                  </div>
                  <ToggleRow
                    label="Show logo on report"
                    checked={templateForm.a4.showLogo}
                    onCheckedChange={(c) => updateA4({ showLogo: c })}
                  />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>

        <aside className="flex min-h-0 min-w-0 flex-col overflow-hidden md:border-l md:border-border md:pl-4 max-md:min-h-[360px]">
          <Card className="flex min-h-0 flex-1 flex-col overflow-hidden shadow-md">
            <CardHeader className="shrink-0 pb-2">
              <CardTitle>Live preview</CardTitle>
              <CardDescription>
                {activeTab === 'thermal' && 'Thermal receipt — updates as you edit'}
                {activeTab === 'a4' && 'A4 invoice — updates as you edit'}
                {activeTab === 'report' && 'A4 report — updates as you edit'}
              </CardDescription>
            </CardHeader>
            <CardContent className="min-h-0 flex-1 overflow-hidden p-3 pt-0">
              {activeTab === 'thermal' && (
                <PrintPreviewFrame
                  html={thermalHtml}
                  variant="thermal"
                  paperWidth={templateForm.thermal.paperWidth}
                  className="h-full"
                />
              )}
              {activeTab === 'a4' && <PrintPreviewFrame html={a4Html} variant="a4" className="h-full" />}
              {activeTab === 'report' && <PrintPreviewFrame html={reportHtml} variant="a4" className="h-full" />}
            </CardContent>
          </Card>
        </aside>
      </div>
      </div>
    </div>
  );
}
