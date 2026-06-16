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
import { useToast } from '@/hooks/use-toast';
import { Save, Loader2, Receipt, FileText, BarChart3, Printer } from 'lucide-react';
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

function PreviewFrame({ html, className }: { html: string; className?: string }) {
  return (
    <iframe
      title="Print preview"
      srcDoc={html}
      className={className}
      style={{ border: 'none', background: '#fff' }}
    />
  );
}

export default function Templates() {
  const { isAdmin, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const { settings, loading, updateSettings } = useInvoiceSettings();
  const { settings: aboutSettings } = useAboutSettings();

  const [companyForm, setCompanyForm] = useState({
    companyName: '',
    address: '',
    phone: '',
    email: '',
    footerText: '',
  });
  const [templateForm, setTemplateForm] = useState<PrintTemplateConfig>(DEFAULT_PRINT_TEMPLATE);
  const [saving, setSaving] = useState(false);
  const [previewTab, setPreviewTab] = useState<'thermal' | 'a4' | 'report'>('thermal');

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

  const previewSettings = useMemo(
    () => ({
      ...settings,
      ...companyForm,
      templateConfig: templateForm,
    }),
    [settings, companyForm, templateForm]
  );

  const logoUrl = aboutSettings.logoUrl;

  const thermalHtml = useMemo(
    () => renderThermalReceiptHtml(SAMPLE_INVOICE, previewSettings),
    [previewSettings]
  );
  const a4Html = useMemo(
    () => renderA4InvoiceHtml(SAMPLE_INVOICE, previewSettings, logoUrl),
    [previewSettings, logoUrl]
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
        logoUrl
      ),
    [previewSettings, logoUrl]
  );

  if (!authLoading && !isAdmin) {
    return <Navigate to="/" replace />;
  }

  if (authLoading || loading) {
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
      toast({ title: 'Templates saved' });
    } catch {
      toast({ title: 'Failed to save', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleTestPrint = () => {
    printThermalReceipt(SAMPLE_INVOICE, previewSettings);
  };

  const updateThermal = (patch: Partial<PrintTemplateConfig['thermal']>) => {
    setTemplateForm((prev) => ({ ...prev, thermal: { ...prev.thermal, ...patch } }));
  };

  const updateA4 = (patch: Partial<PrintTemplateConfig['a4']>) => {
    setTemplateForm((prev) => ({ ...prev, a4: { ...prev.a4, ...patch } }));
  };

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold">Print Templates</h1>
          <p className="text-muted-foreground mt-1">
            Thermal receipt for customers · A4 for invoices & multi-day reports
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={handleTestPrint}>
            <Printer className="w-4 h-4 mr-2" />
            Test thermal print
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
            Save templates
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Editor */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Shop details</CardTitle>
              <CardDescription>Shown on all printed documents</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2 sm:col-span-2">
                  <Label>Shop name</Label>
                  <Input
                    value={companyForm.companyName}
                    onChange={(e) => setCompanyForm({ ...companyForm, companyName: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label>Phone</Label>
                  <Input
                    value={companyForm.phone}
                    onChange={(e) => setCompanyForm({ ...companyForm, phone: e.target.value })}
                  />
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Currency symbol ({templateForm.currencySymbol}) — change in{' '}
                  <Link to="/settings" className="text-primary underline">
                    Settings
                  </Link>
                </p>
                <div className="space-y-2 sm:col-span-2">
                  <Label>Address</Label>
                  <Textarea
                    rows={2}
                    value={companyForm.address}
                    onChange={(e) => setCompanyForm({ ...companyForm, address: e.target.value })}
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label>Default footer notes</Label>
                  <Textarea
                    rows={2}
                    value={companyForm.footerText}
                    onChange={(e) => setCompanyForm({ ...companyForm, footerText: e.target.value })}
                    placeholder="Returns within 7 days with receipt..."
                  />
                </div>
              </div>
            </CardContent>
          </Card>

          <Tabs defaultValue="thermal">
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
                  <CardTitle>Thermal receipt (customer)</CardTitle>
                  <CardDescription>58mm or 80mm — used at POS checkout & reprint</CardDescription>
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
                        <SelectItem value="58mm">58mm (small)</SelectItem>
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
                      placeholder="Follow us on WhatsApp: 03xx..."
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-4 pt-2">
                    {[
                      ['showAddress', 'Show address'],
                      ['showPhone', 'Show phone'],
                      ['showCustomer', 'Show customer name'],
                    ].map(([key, label]) => (
                      <div key={key} className="flex items-center justify-between rounded-lg border p-3">
                        <Label className="text-sm font-normal">{label}</Label>
                        <Switch
                          checked={templateForm.thermal[key as keyof typeof templateForm.thermal] as boolean}
                          onCheckedChange={(c) => updateThermal({ [key]: c } as Partial<typeof templateForm.thermal>)}
                        />
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="a4" className="mt-4">
              <Card>
                <CardHeader>
                  <CardTitle>A4 invoice</CardTitle>
                  <CardDescription>Full-page invoice when you need A4 copy</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-2">
                    <Label>Document title</Label>
                    <Input
                      value={templateForm.a4.invoiceTitle}
                      onChange={(e) => updateA4({ invoiceTitle: e.target.value })}
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-lg border p-3">
                    <Label className="font-normal">Show logo on A4 (from About settings)</Label>
                    <Switch
                      checked={templateForm.a4.showLogo}
                      onCheckedChange={(c) => updateA4({ showLogo: c })}
                    />
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="report" className="mt-4">
              <Card>
                <CardHeader>
                  <CardTitle>A4 sales report</CardTitle>
                  <CardDescription>Multi-day analytics — print from Analytics page</CardDescription>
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
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>

        {/* Preview */}
        <div className="space-y-4">
          <Card className="sticky top-4">
            <CardHeader>
              <CardTitle>Live preview</CardTitle>
              <CardDescription>Sample data — updates as you edit</CardDescription>
            </CardHeader>
            <CardContent>
              <Tabs value={previewTab} onValueChange={(v) => setPreviewTab(v as typeof previewTab)}>
                <TabsList className="mb-4">
                  <TabsTrigger value="thermal">Thermal</TabsTrigger>
                  <TabsTrigger value="a4">A4 Invoice</TabsTrigger>
                  <TabsTrigger value="report">A4 Report</TabsTrigger>
                </TabsList>
                <TabsContent value="thermal">
                  <div className="flex justify-center bg-zinc-100 rounded-lg p-4 min-h-[520px]">
                    <PreviewFrame
                      html={thermalHtml}
                      className={`${templateForm.thermal.paperWidth === '58mm' ? 'w-[58mm]' : 'w-[80mm]'} min-h-[480px] shadow-lg rounded-sm`}
                    />
                  </div>
                </TabsContent>
                <TabsContent value="a4">
                  <div className="bg-zinc-100 rounded-lg p-2 overflow-auto max-h-[600px]">
                    <PreviewFrame html={a4Html} className="w-full min-h-[560px] shadow-md" />
                  </div>
                </TabsContent>
                <TabsContent value="report">
                  <div className="bg-zinc-100 rounded-lg p-2 overflow-auto max-h-[600px]">
                    <PreviewFrame html={reportHtml} className="w-full min-h-[560px] shadow-md" />
                  </div>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
