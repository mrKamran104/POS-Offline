import { useState, useEffect, useMemo } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { useAboutSettings } from '@/hooks/useAboutSettings';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  Save,
  Loader2,
  Receipt,
  FileText,
  BarChart3,
  Printer,
  ImageIcon,
  LayoutTemplate,
  ArrowLeft,
} from 'lucide-react';
import { Invoice } from '@/types/pos';
import {
  DEFAULT_PRINT_TEMPLATE,
  mergePrintTemplate,
  PrintTemplateConfig,
  renderA4InvoiceHtml,
  renderA4ReportHtml,
  renderThermalReceiptHtml,
  printThermalReceipt,
  printA4Invoice,
  printA4Report,
} from '@/lib/print';
import { PrintPreviewFrame } from '@/components/PrintPreviewFrame';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { cn } from '@/lib/utils';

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
  paymentMethod: 'cash',
  cashAmount: 3000,
  salesman: 'Cashier 1',
  createdAt: new Date().toISOString(),
};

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
    <label className="flex items-center justify-between gap-2 border-b border-border/70 px-2 py-1.5 last:border-0 cursor-pointer hover:bg-primary/[0.04]">
      <span className="min-w-0">
        <span className="text-xs font-medium block">{label}</span>
        {hint ? <span className="text-[10px] text-muted-foreground">{hint}</span> : null}
      </span>
      <Switch checked={checked} onCheckedChange={onCheckedChange} />
    </label>
  );
}

const TABS: { id: TemplateTab; label: string; icon: typeof Receipt }[] = [
  { id: 'thermal', label: 'Thermal', icon: Receipt },
  { id: 'a4', label: 'A4 Invoice', icon: FileText },
  { id: 'report', label: 'A4 Report', icon: BarChart3 },
];

export default function TemplatesPage() {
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
  const [printers, setPrinters] = useState<{ name: string; displayName: string; isDefault: boolean }[]>(
    []
  );
  const isDesktop = Boolean(typeof window !== 'undefined' && window.electronAPI?.isDesktop);
  const [activeTab, setActiveTab] = useState<TemplateTab>('thermal');

  useEffect(() => {
    if (!isDesktop || !window.electronAPI?.listPrinters) return;
    void window.electronAPI.listPrinters().then(setPrinters).catch(() => setPrinters([]));
  }, [isDesktop]);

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

  const previewInvoice = useMemo(() => {
    if (!templateForm.taxEnabled || templateForm.taxRatePercent <= 0) return SAMPLE_INVOICE;
    const taxable = SAMPLE_INVOICE.subtotal - SAMPLE_INVOICE.discount;
    const tax = Math.round(((taxable * templateForm.taxRatePercent) / 100) * 100) / 100;
    return {
      ...SAMPLE_INVOICE,
      tax,
      total: taxable + tax,
      cashAmount: taxable + tax,
    };
  }, [templateForm.taxEnabled, templateForm.taxRatePercent]);

  const previewLogo = logoUrl.trim() || null;

  const thermalHtml = useMemo(
    () => renderThermalReceiptHtml(previewInvoice, previewSettings, previewLogo),
    [previewInvoice, previewSettings, previewLogo]
  );
  const a4Html = useMemo(
    () => renderA4InvoiceHtml(previewInvoice, previewSettings, previewLogo),
    [previewInvoice, previewSettings, previewLogo]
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
      <PageShell fillViewport>
        <div className="flex flex-1 items-center justify-center min-h-[400px]">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      </PageShell>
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
          lowStockThreshold: mergePrintTemplate(settings.templateConfig).lowStockThreshold,
          enableDayClose: mergePrintTemplate(settings.templateConfig).enableDayClose,
          taxEnabled: mergePrintTemplate(settings.templateConfig).taxEnabled,
          taxRatePercent: mergePrintTemplate(settings.templateConfig).taxRatePercent,
          taxLabel: mergePrintTemplate(settings.templateConfig).taxLabel,
          expiryWarnDays: mergePrintTemplate(settings.templateConfig).expiryWarnDays,
        },
      });
      if (aboutSettings.id) {
        await updateAbout({ logoUrl: logoUrl.trim() || null });
      }
      toast({ title: 'Invoice setup saved' });
    } catch {
      toast({ title: 'Failed to save', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleTestPrint = async () => {
    let ok = false;
    if (activeTab === 'thermal') {
      ok = await printThermalReceipt(previewInvoice, previewSettings, previewLogo);
    } else if (activeTab === 'a4') {
      ok = printA4Invoice(previewInvoice, previewSettings, previewLogo);
    } else {
      ok = printA4Report(
        {
          periodLabel: '01 Jun 2026 - 30 Jun 2026',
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
      );
    }
    if (!ok) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups for this app, then try again.',
        variant: 'destructive',
      });
    }
  };

  const updateThermal = (patch: Partial<PrintTemplateConfig['thermal']>) => {
    setTemplateForm((prev) => ({ ...prev, thermal: { ...prev.thermal, ...patch } }));
  };

  const updateA4 = (patch: Partial<PrintTemplateConfig['a4']>) => {
    setTemplateForm((prev) => ({ ...prev, a4: { ...prev.a4, ...patch } }));
  };

  const previewLabel =
    activeTab === 'thermal'
      ? `Thermal · ${templateForm.thermal.paperWidth}`
      : activeTab === 'a4'
        ? 'A4 Invoice'
        : 'A4 Sales Report';

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Invoice Setup"
        icon={LayoutTemplate}
        subtitle="Shop identity · Receipt / invoice / report layout"
        actions={
          <>
            <Button type="button" variant="outline" size="sm" className="h-8" asChild>
              <Link to="/settings">
                <ArrowLeft className="w-3.5 h-3.5 mr-1" />
                Back to Settings
              </Link>
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={handleTestPrint}>
              <Printer className="w-3.5 h-3.5 mr-1" />
              {activeTab === 'thermal' ? 'Test thermal' : activeTab === 'a4' ? 'Test A4' : 'Test report'}
            </Button>
            <Button type="button" size="sm" className="h-8 font-bold" onClick={handleSave} disabled={saving}>
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5 mr-1" />
              )}
              Save
            </Button>
          </>
        }
      />

      <div className="grid h-full min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.95fr)]">
        <div className="min-h-0 min-w-0 overflow-y-auto overscroll-contain pr-0.5">
          <div className="flex flex-col gap-2 pb-1">
            <Panel title="Shop identity">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Field label="Shop name *" className="sm:col-span-2">
                  <Input
                    value={companyForm.companyName}
                    onChange={(e) => setCompanyForm({ ...companyForm, companyName: e.target.value })}
                    placeholder="Your shop name"
                    className="h-9"
                  />
                </Field>
                <Field label="Phone">
                  <Input
                    value={companyForm.phone}
                    onChange={(e) => setCompanyForm({ ...companyForm, phone: e.target.value })}
                    placeholder="03xx-xxxxxxx"
                    className="h-9"
                  />
                </Field>
                <Field label="Email">
                  <Input
                    type="email"
                    value={companyForm.email}
                    onChange={(e) => setCompanyForm({ ...companyForm, email: e.target.value })}
                    placeholder="shop@email.com"
                    className="h-9"
                  />
                </Field>
                <Field label="Address" className="sm:col-span-2">
                  <Textarea
                    rows={2}
                    value={companyForm.address}
                    onChange={(e) => setCompanyForm({ ...companyForm, address: e.target.value })}
                    placeholder="Shop address"
                    className="min-h-[56px] resize-none"
                  />
                </Field>
                <Field
                  label="Logo URL"
                  hint="PNG/JPG — A4 prints; thermal if Logo toggle is on"
                  className="sm:col-span-2"
                >
                  <div className="flex gap-2 items-start">
                    <div className="relative flex-1">
                      <ImageIcon className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        value={logoUrl}
                        onChange={(e) => setLogoUrl(e.target.value)}
                        placeholder="https://yoursite.com/logo.png"
                        className="h-9 pl-8"
                      />
                    </div>
                    {previewLogo ? (
                      <div className="h-9 w-14 shrink-0 rounded border bg-muted/40 flex items-center justify-center overflow-hidden">
                        <img
                          src={previewLogo}
                          alt="Logo"
                          className="max-h-8 max-w-full object-contain"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                </Field>
                <Field label="Footer notes" className="sm:col-span-2">
                  <Input
                    value={companyForm.footerText}
                    onChange={(e) => setCompanyForm({ ...companyForm, footerText: e.target.value })}
                    placeholder="Returns within 7 days with receipt..."
                    className="h-9"
                  />
                </Field>
              </div>
              <p className="mt-2 text-[10px] text-muted-foreground">
                Currency ({templateForm.currencySymbol}) &amp; timezone — set in Settings
              </p>
            </Panel>

            <div className="flex rounded-md border border-border overflow-hidden shrink-0">
              {TABS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={cn(
                    'flex-1 flex items-center justify-center gap-1.5 px-2 py-2 text-xs font-bold uppercase tracking-wide transition-colors border-r last:border-r-0 border-border',
                    activeTab === id
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted/40 text-muted-foreground hover:bg-primary/10 hover:text-primary'
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {label}
                </button>
              ))}
            </div>

            {activeTab === 'thermal' && (
              <Panel title="Thermal receipt · 58mm / 80mm">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-3">
                  <Field label="Paper width">
                    <Select
                      value={templateForm.thermal.paperWidth}
                      onValueChange={(v: '58mm' | '80mm') => updateThermal({ paperWidth: v })}
                    >
                      <SelectTrigger className="h-9">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="58mm">58mm (small)</SelectItem>
                        <SelectItem value="80mm">80mm (standard)</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                  <Field label="Receipt title">
                    <Input
                      value={templateForm.thermal.receiptLabel}
                      onChange={(e) => updateThermal({ receiptLabel: e.target.value })}
                      placeholder="SALE RECEIPT"
                      className="h-9"
                    />
                  </Field>
                  <Field label="Header line" className="sm:col-span-2">
                    <Input
                      value={templateForm.thermal.headerLine}
                      onChange={(e) => updateThermal({ headerLine: e.target.value })}
                      placeholder="Optional tagline"
                      className="h-9"
                    />
                  </Field>
                  <Field label="Thank you message" className="sm:col-span-2">
                    <Input
                      value={templateForm.thermal.thankYouLine}
                      onChange={(e) => updateThermal({ thankYouLine: e.target.value })}
                      className="h-9"
                    />
                  </Field>
                  <Field label="Extra footer" className="sm:col-span-2">
                    <Input
                      value={templateForm.thermal.footerLine}
                      onChange={(e) => updateThermal({ footerLine: e.target.value })}
                      placeholder="WhatsApp: 03xx..."
                      className="h-9"
                    />
                  </Field>
                </div>
                <div className="rounded border border-border overflow-hidden">
                  <div className="bg-muted/50 px-2 py-1 text-[10px] font-bold uppercase text-muted-foreground">
                    Show on receipt
                  </div>
                  <ToggleRow
                    label="Logo"
                    hint="Needs logo URL"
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
                  <ToggleRow
                    label="Cashier / salesman"
                    checked={templateForm.thermal.showCashierLine || templateForm.thermal.showSalesman}
                    onCheckedChange={(c) => updateThermal({ showCashierLine: c, showSalesman: c })}
                  />
                  <ToggleRow
                    label="Payment & change"
                    hint="Cash / card / credit / tendered"
                    checked={templateForm.thermal.showPayment}
                    onCheckedChange={(c) => updateThermal({ showPayment: c })}
                  />
                </div>
                {isDesktop && (
                  <div className="mt-3 rounded border border-border overflow-hidden">
                    <div className="bg-muted/50 px-2 py-1 text-[10px] font-bold uppercase text-muted-foreground">
                      Direct print (desktop)
                    </div>
                    <div className="p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <Field label="Thermal printer" className="sm:col-span-2">
                        <Select
                          value={templateForm.thermal.printerName || '__default__'}
                          onValueChange={(v) =>
                            updateThermal({ printerName: v === '__default__' ? '' : v })
                          }
                        >
                          <SelectTrigger className="h-9">
                            <SelectValue placeholder="System default" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__default__">System default</SelectItem>
                            {printers.map((p) => (
                              <SelectItem key={p.name} value={p.name}>
                                {p.displayName}
                                {p.isDefault ? ' (default)' : ''}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                      <ToggleRow
                        label="Silent print"
                        hint="Skip Windows print dialog"
                        checked={templateForm.thermal.silentPrint}
                        onCheckedChange={(c) => updateThermal({ silentPrint: c })}
                      />
                      <ToggleRow
                        label="Open cash drawer"
                        hint="ESC/POS kick after print (needs printer name)"
                        checked={templateForm.thermal.openCashDrawer}
                        onCheckedChange={(c) => updateThermal({ openCashDrawer: c })}
                      />
                    </div>
                  </div>
                )}
              </Panel>
            )}

            {activeTab === 'a4' && (
              <Panel title="A4 invoice · Invoices page print">
                <div className="space-y-2.5">
                  <Field label="Document title">
                    <Input
                      value={templateForm.a4.invoiceTitle}
                      onChange={(e) => updateA4({ invoiceTitle: e.target.value })}
                      placeholder="TAX INVOICE"
                      className="h-9"
                    />
                  </Field>
                  <div className="rounded border border-border overflow-hidden">
                    <div className="bg-muted/50 px-2 py-1 text-[10px] font-bold uppercase text-muted-foreground">
                      Show on invoice
                    </div>
                    <ToggleRow
                      label="Logo"
                      hint="Uses logo URL above"
                      checked={templateForm.a4.showLogo}
                      onCheckedChange={(c) => updateA4({ showLogo: c })}
                    />
                    <ToggleRow
                      label="Address"
                      checked={templateForm.a4.showAddress}
                      onCheckedChange={(c) => updateA4({ showAddress: c })}
                    />
                    <ToggleRow
                      label="Phone"
                      checked={templateForm.a4.showPhone}
                      onCheckedChange={(c) => updateA4({ showPhone: c })}
                    />
                    <ToggleRow
                      label="Email"
                      checked={templateForm.a4.showEmail}
                      onCheckedChange={(c) => updateA4({ showEmail: c })}
                    />
                    <ToggleRow
                      label="Customer name"
                      checked={templateForm.a4.showCustomer}
                      onCheckedChange={(c) => updateA4({ showCustomer: c })}
                    />
                    <ToggleRow
                      label="Salesman"
                      checked={templateForm.a4.showSalesman}
                      onCheckedChange={(c) => updateA4({ showSalesman: c })}
                    />
                    <ToggleRow
                      label="Payment details"
                      checked={templateForm.a4.showPayment}
                      onCheckedChange={(c) => updateA4({ showPayment: c })}
                    />
                  </div>
                </div>
              </Panel>
            )}

            {activeTab === 'report' && (
              <Panel title="A4 sales report · Analytics print">
                <div className="space-y-2.5">
                  <Field label="Report title">
                    <Input
                      value={templateForm.a4.reportTitle}
                      onChange={(e) => updateA4({ reportTitle: e.target.value })}
                      className="h-9"
                    />
                  </Field>
                  <Field label="Report footer">
                    <Input
                      value={templateForm.a4.reportFooter}
                      onChange={(e) => updateA4({ reportFooter: e.target.value })}
                      className="h-9"
                    />
                  </Field>
                  <div className="rounded border border-border overflow-hidden">
                    <ToggleRow
                      label="Show logo on report"
                      checked={templateForm.a4.showLogo}
                      onCheckedChange={(c) => updateA4({ showLogo: c })}
                    />
                  </div>
                </div>
              </Panel>
            )}
          </div>
        </div>

        <aside className="flex h-full min-h-[320px] min-w-0 flex-col overflow-hidden rounded-md border border-border bg-card lg:min-h-0">
          <div className="flex items-center justify-between gap-2 border-b border-primary/15 bg-primary/[0.06] px-3 py-1.5 shrink-0">
            <h2 className="text-xs font-bold uppercase tracking-wide text-primary">Live preview</h2>
            <span className="text-[10px] font-semibold text-muted-foreground tabular-nums">
              {previewLabel}
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden bg-muted/30 p-2">
            {activeTab === 'thermal' && (
              <PrintPreviewFrame
                html={thermalHtml}
                variant="thermal"
                paperWidth={templateForm.thermal.paperWidth}
                className="h-full"
              />
            )}
            {activeTab === 'a4' && (
              <PrintPreviewFrame html={a4Html} variant="a4" className="h-full" />
            )}
            {activeTab === 'report' && (
              <PrintPreviewFrame html={reportHtml} variant="a4" className="h-full" />
            )}
          </div>
          <div className="border-t border-border bg-muted/40 px-3 py-1 text-[10px] text-muted-foreground shrink-0">
            Preview updates as you type · Save to apply on real prints
          </div>
        </aside>
      </div>
    </PageShell>
  );
}
