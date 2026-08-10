import {
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useDeferredValue,
  useCallback,
} from 'react';
import { Link, Navigate } from 'react-router-dom';
import { usePermissions } from '@/hooks/usePermissions';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { useAboutSettings } from '@/hooks/useAboutSettings';
import { useAppInfo } from '@/hooks/useAppInfo';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  Save,
  Loader2,
  Receipt,
  FileText,
  BarChart3,
  Printer,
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
import { clampText, clampTemplateConfig, clampCompanyFields, getTextCountProps } from '@/lib/fieldLimits';
import {
  invalidateUploadedLogoCache,
  isUploadedLogoRef,
  resolveLogoUrl,
} from '@/lib/logoAsset';
import { api } from '@/lib/api';
import { SetupPanel, SetupField, SetupToggleRow } from '@/components/setup/SetupForm';
import { SetupPageIntro } from '@/components/setup/SetupPageIntro';
import { ShopLogoField } from '@/components/setup/ShopLogoField';
import { PrintPreviewFrame } from '@/components/PrintPreviewFrame';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { cn } from '@/lib/utils';
import { type ShopType } from '@/lib/shopType';

type TemplateTab = 'thermal' | 'a4' | 'report';

const SAMPLE_INVOICE_GENERAL: Invoice = {
  id: 'preview',
  invoiceNumber: 'INV-000042',
  customerName: 'Walk-in Customer',
  items: [
    { productId: '1', productName: 'Premium Basmati Rice 5kg', quantity: 2, costPrice: 800, sellingPrice: 950, total: 1900, discountPercent: 3, discount: 57 },
    { productId: '2', productName: 'Cooking Oil 1L', quantity: 1, costPrice: 420, sellingPrice: 480, total: 480, discountPercent: 5, discount: 24 },
    { productId: '3', productName: 'Tea Pack', quantity: 3, costPrice: 120, sellingPrice: 150, total: 450, discountPercent: 11, discount: 49 },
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

const SAMPLE_INVOICE_PHARMACY: Invoice = {
  id: 'preview',
  invoiceNumber: 'INV-000042',
  customerName: 'Walk-in Customer',
  items: [
    {
      productId: '1',
      productName: 'Panadol 500mg',
      quantity: 2,
      costPrice: 28,
      sellingPrice: 40,
      total: 80,
      saleUnit: 'strip',
      unitsPerPack: 10,
      discountPercent: 5,
      discount: 4,
    },
    {
      productId: '2',
      productName: 'Augmentin 625mg Tab',
      quantity: 5,
      costPrice: 22,
      sellingPrice: 28,
      total: 140,
      saleUnit: 'loose',
      unitsPerPack: 10,
      discountPercent: 10,
      discount: 14,
    },
    {
      productId: '3',
      productName: 'Calpol Syrup 60ml',
      quantity: 1,
      costPrice: 85,
      sellingPrice: 115,
      total: 115,
      discountPercent: 6,
      discount: 7,
    },
  ],
  subtotal: 335,
  discount: 25,
  total: 310,
  profit: 117,
  paymentMethod: 'cash',
  cashAmount: 350,
  salesman: 'Cashier 1',
  createdAt: new Date().toISOString(),
};

function sampleInvoiceFor(shopType: ShopType): Invoice {
  return shopType === 'pharmacy' ? SAMPLE_INVOICE_PHARMACY : SAMPLE_INVOICE_GENERAL;
}

function sampleTopProducts(shopType: ShopType) {
  if (shopType === 'pharmacy') {
    return [
      { name: 'Panadol 500mg', quantity: 120, revenue: 4800 },
      { name: 'Augmentin 625mg Tab', quantity: 48, revenue: 13440 },
    ];
  }
  return [
    { name: 'Basmati Rice 5kg', quantity: 48, revenue: 45600 },
    { name: 'Cooking Oil 1L', quantity: 36, revenue: 17280 },
  ];
}

function DirectPrintPanel({
  printers,
  printerName,
  printerHint,
  silentPrint,
  openCashDrawer,
  cashDrawerAvailable,
  onPrinterChange,
  onSilentPrintChange,
  onCashDrawerChange,
}: {
  printers: { name: string; displayName: string; isDefault: boolean }[];
  printerName: string;
  printerHint: string;
  silentPrint: boolean;
  openCashDrawer: boolean;
  cashDrawerAvailable: boolean;
  onPrinterChange: (name: string) => void;
  onSilentPrintChange: (v: boolean) => void;
  onCashDrawerChange: (v: boolean) => void;
}) {
  return (
    <div className="rounded border border-border overflow-hidden">
      <div className="bg-muted/50 px-2 py-1 text-[10px] font-bold uppercase text-muted-foreground">
        Direct print (desktop)
      </div>
      <div className="p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <SetupField
          label="Thermal printer"
          hint={printerHint ? `Selected: ${printerHint}` : 'Uses Windows default if none picked'}
          className="sm:col-span-2"
        >
          <Select
            value={printerName || '__default__'}
            onValueChange={(v) => onPrinterChange(v === '__default__' ? '' : v)}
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
        </SetupField>
        <SetupToggleRow
          label="Silent print"
          hint="Print receipt directly — no confirmation dialog"
          checked={silentPrint}
          onCheckedChange={onSilentPrintChange}
        />
        <SetupToggleRow
          label="Open cash drawer"
          hint={
            cashDrawerAvailable
              ? 'Send drawer kick after each receipt prints'
              : 'Only available in the Windows desktop app'
          }
          checked={openCashDrawer}
          onCheckedChange={onCashDrawerChange}
          disabled={!cashDrawerAvailable}
        />
      </div>
    </div>
  );
}

const TABS: { id: TemplateTab; label: string; icon: typeof Receipt }[] = [
  { id: 'thermal', label: 'Thermal', icon: Receipt },
  { id: 'a4', label: 'A4 Invoice', icon: FileText },
  { id: 'report', label: 'A4 Report', icon: BarChart3 },
];

export default function TemplatesPage() {
  const { canAccessPage } = usePermissions();
  const { toast } = useToast();
  const { settings, loading, loadError, updateSettings } = useInvoiceSettings();
  const {
    settings: aboutSettings,
    loading: aboutLoading,
    loadError: aboutLoadError,
    updateSettings: updateAbout,
    refetch: refetchAbout,
  } = useAboutSettings();

  const [companyForm, setCompanyForm] = useState({
    companyName: '',
    address: '',
    phone: '',
    email: '',
    footerText: '',
  });
  const [logoPendingDataUrl, setLogoPendingDataUrl] = useState<string | null>(null);
  const [logoRemoved, setLogoRemoved] = useState(false);
  const [previewLogoResolved, setPreviewLogoResolved] = useState<string | null>(null);
  const [templateForm, setTemplateForm] = useState<PrintTemplateConfig>(DEFAULT_PRINT_TEMPLATE);
  const [saving, setSaving] = useState(false);
  const [printers, setPrinters] = useState<{ name: string; displayName: string; isDefault: boolean }[]>(
    []
  );
  const isDesktop = Boolean(typeof window !== 'undefined' && window.electronAPI?.isDesktop);
  const canDirectPrint = Boolean(isDesktop && window.electronAPI?.printHtmlSilent);
  const { isWindows, platform } = useAppInfo();
  const cashDrawerAvailable =
    isWindows || platform === 'win32' || /win/i.test(typeof navigator !== 'undefined' ? navigator.platform : '');
  const [activeTab, setActiveTab] = useState<TemplateTab>('thermal');
  const [hydrated, setHydrated] = useState(false);
  const [mountId] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const [pageRestoreTick, setPageRestoreTick] = useState(0);
  const hydratedForRef = useRef<string | null>(null);
  const logoHydratedRef = useRef(false);
  const allowed = canAccessPage('templates') || canAccessPage('settings');

  useEffect(() => {
    if (!canDirectPrint || !window.electronAPI?.listPrinters) return;
    void window.electronAPI.listPrinters().then(setPrinters).catch(() => setPrinters([]));
  }, [canDirectPrint]);

  const savedSnapshot = useMemo(() => {
    if (loading || loadError || !settings.id || !hydrated) {
      return null;
    }
    return {
      company: {
        companyName: settings.companyName,
        address: settings.address,
        phone: settings.phone,
        email: settings.email,
        footerText: settings.footerText,
      },
      template: mergePrintTemplate(settings.templateConfig),
      logoUrl: aboutLoadError ? '' : aboutSettings.logoUrl || '',
    };
  }, [loading, loadError, settings, aboutSettings.logoUrl, aboutLoadError, hydrated]);

  const logoDirty = useMemo(() => {
    if (!savedSnapshot) return false;
    const saved = savedSnapshot.logoUrl || '';
    if (logoRemoved && saved) return true;
    return Boolean(logoPendingDataUrl);
  }, [savedSnapshot, logoRemoved, logoPendingDataUrl]);

  const isDirty = useMemo(() => {
    if (!savedSnapshot) return false;
    return (
      companyForm.companyName !== savedSnapshot.company.companyName ||
      companyForm.address !== savedSnapshot.company.address ||
      companyForm.phone !== savedSnapshot.company.phone ||
      companyForm.email !== savedSnapshot.company.email ||
      companyForm.footerText !== savedSnapshot.company.footerText ||
      JSON.stringify(templateForm) !== JSON.stringify(savedSnapshot.template) ||
      logoDirty
    );
  }, [savedSnapshot, companyForm, templateForm, logoDirty]);

  const syncFormFromServer = useCallback(() => {
    setCompanyForm(
      clampCompanyFields({
        companyName: settings.companyName || '',
        address: settings.address || '',
        phone: settings.phone || '',
        email: settings.email || '',
        footerText: settings.footerText || '',
      })
    );
    setTemplateForm(clampTemplateConfig(mergePrintTemplate(settings.templateConfig)));
    setHydrated(true);
  }, [settings]);

  // Fresh sync when this page opens.
  useLayoutEffect(() => {
    if (loading || loadError || !settings.id) return;

    const hydrateKey = `${mountId}:${pageRestoreTick}`;
    if (hydratedForRef.current === hydrateKey) return;

    syncFormFromServer();
    hydratedForRef.current = hydrateKey;
  }, [mountId, pageRestoreTick, loading, loadError, settings, syncFormFromServer]);

  useLayoutEffect(() => {
    if (aboutLoading || aboutLoadError || !hydrated) return;
    if (logoHydratedRef.current) return;
    logoHydratedRef.current = true;
    setLogoPendingDataUrl(null);
    setLogoRemoved(false);
  }, [aboutLoading, aboutLoadError, aboutSettings.logoUrl, hydrated]);

  useEffect(() => {
    if (logoRemoved) {
      setPreviewLogoResolved(null);
      return;
    }
    if (logoPendingDataUrl) {
      setPreviewLogoResolved(logoPendingDataUrl);
      return;
    }
    let cancelled = false;
    void resolveLogoUrl(aboutSettings.logoUrl).then((resolved) => {
      if (!cancelled) setPreviewLogoResolved(resolved);
    });
    return () => {
      cancelled = true;
    };
  }, [logoRemoved, logoPendingDataUrl, aboutSettings.logoUrl]);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        hydratedForRef.current = null;
        logoHydratedRef.current = false;
        setPageRestoreTick((tick) => tick + 1);
      }
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const previewSettings = useMemo(
    () => ({
      ...settings,
      ...companyForm,
      templateConfig: templateForm,
    }),
    [settings, companyForm, templateForm]
  );

  const previewInvoice = useMemo(() => {
    const sample = sampleInvoiceFor(templateForm.shopType);
    const taxBase = () => {
      if (!templateForm.taxEnabled || templateForm.taxRatePercent <= 0) return sample;
      const taxable = sample.subtotal - sample.discount;
      const tax = Math.round(((taxable * templateForm.taxRatePercent) / 100) * 100) / 100;
      return {
        ...sample,
        tax,
        total: taxable + tax,
        cashAmount: taxable + tax,
      };
    };
    const base = taxBase();
    const showBatchPreview = templateForm.a4.showBatchExpiry || templateForm.shopType === 'pharmacy';
    if (!showBatchPreview) return base;
    return {
      ...base,
      items: base.items.map((item, i) => ({
        ...item,
        batchAllocations:
          i === 0
            ? [{ batchId: 'b1', batchNo: 'B2401', expiryDate: '2026-08-15', qty: item.quantity, costPrice: item.costPrice }]
            : i === 1
              ? [{ batchId: 'b2', batchNo: 'LOT-88', expiryDate: '2026-12-01', qty: item.quantity, costPrice: item.costPrice }]
              : [{ batchId: 'b3', batchNo: 'CP-03', expiryDate: '2027-03-20', qty: item.quantity, costPrice: item.costPrice }],
      })),
    };
  }, [
    templateForm.shopType,
    templateForm.taxEnabled,
    templateForm.taxRatePercent,
    templateForm.a4.showBatchExpiry,
  ]);

  const previewLogo = previewLogoResolved;

  // Defer heavy preview rebuild so address/phone typing stays smooth.
  const deferredSettings = useDeferredValue(previewSettings);
  const deferredInvoice = useDeferredValue(previewInvoice);
  const deferredLogo = useDeferredValue(previewLogo);
  const deferredPaperWidth = useDeferredValue(templateForm.thermal.paperWidth);

  const thermalHtml = useMemo(
    () => renderThermalReceiptHtml(deferredInvoice, deferredSettings, deferredLogo),
    [deferredInvoice, deferredSettings, deferredLogo]
  );
  const a4Html = useMemo(
    () => renderA4InvoiceHtml(deferredInvoice, deferredSettings, deferredLogo),
    [deferredInvoice, deferredSettings, deferredLogo]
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
          topProducts: sampleTopProducts(templateForm.shopType),
        },
        deferredSettings,
        deferredLogo
      ),
    [deferredSettings, deferredLogo, templateForm.shopType]
  );

  // Must run before any early return below (Rules of Hooks — same hooks every render).
  const selectedPrinterLabel = useMemo(() => {
    const name = templateForm.thermal.printerName?.trim();
    if (!name) {
      const def = printers.find((p) => p.isDefault);
      return def?.displayName || 'System default';
    }
    return printers.find((p) => p.name === name)?.displayName || name;
  }, [templateForm.thermal.printerName, printers]);

  if (!loading && !allowed) {
    return <Navigate to="/pos" replace />;
  }

  if (loading) {
    return (
      <PageShell fillViewport>
        <div className="flex flex-1 items-center justify-center min-h-[400px]">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      </PageShell>
    );
  }

  if (loadError || !settings.id) {
    return (
      <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
        <PageTitleBar title="Invoice template" icon={LayoutTemplate} subtitle="Could not load setup" />
        <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
          Settings failed to load. Try again.
        </div>
      </PageShell>
    );
  }

  const handleSave = async () => {
    if (!companyForm.companyName.trim()) {
      toast({ title: 'Shop name is required', variant: 'destructive' });
      return;
    }
    if (!hydrated) {
      toast({ title: 'Still loading setup…', variant: 'destructive' });
      return;
    }
    setSaving(true);
    try {
      const shopTpl = mergePrintTemplate(settings.templateConfig);
      const savedLogo = savedSnapshot?.logoUrl || '';
      const savedIsUpload = isUploadedLogoRef(savedLogo);

      if (aboutSettings.id && logoDirty) {
        if (logoPendingDataUrl) {
          await api.uploadShopLogo({ dataUrl: logoPendingDataUrl });
          invalidateUploadedLogoCache();
        } else if (logoRemoved) {
          if (savedIsUpload) {
            await api.removeShopLogo();
          } else if (savedLogo) {
            await updateAbout({ logoUrl: null });
          }
          invalidateUploadedLogoCache();
        }
      }

      await updateSettings({
        ...clampCompanyFields(companyForm),
        templateConfig: clampTemplateConfig({
          ...templateForm,
          currencySymbol: shopTpl.currencySymbol,
          timezone: shopTpl.timezone,
          shopType: shopTpl.shopType,
          showBatchExpiry: shopTpl.showBatchExpiry,
          lowStockThreshold: shopTpl.lowStockThreshold,
          enableDayClose: shopTpl.enableDayClose,
          enableCustomers: shopTpl.enableCustomers,
          enableQuotations: shopTpl.enableQuotations,
          taxEnabled: shopTpl.taxEnabled,
          taxRatePercent: shopTpl.taxRatePercent,
          taxLabel: shopTpl.taxLabel,
          expiryWarnDays: shopTpl.expiryWarnDays,
        }),
      });

      if (logoDirty) {
        setLogoPendingDataUrl(null);
        setLogoRemoved(false);
        await refetchAbout();
        logoHydratedRef.current = true;
      }

      toast({ title: 'Invoice setup saved' });
    } catch {
      toast({ title: 'Failed to save', variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const confirmLeaveIfDirty = (e: React.MouseEvent) => {
    if (!isDirty) return;
    if (!window.confirm('You have unsaved changes. Leave without saving?')) {
      e.preventDefault();
    }
  };

  const handleTestPrint = async () => {
    let ok = false;
    if (activeTab === 'thermal') {
      const printed = await printThermalReceipt(previewInvoice, previewSettings, previewLogo);
      ok = printed.ok;
      if (printed.usedDialogFallback) {
        toast({
          title: 'Direct print failed',
          description: printed.error || 'Opened the system print dialog instead.',
          variant: 'destructive',
        });
      }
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
          topProducts: sampleTopProducts(templateForm.shopType),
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
        title="Invoice template"
        icon={LayoutTemplate}
        subtitle="Shop details & how bills print"
        notice={
          isDirty ? (
            <span className="text-amber-700 dark:text-amber-400">Unsaved changes — click Save to apply.</span>
          ) : undefined
        }
        actions={
          <>
            <Button type="button" variant="outline" size="sm" className="h-8" asChild>
              <Link to="/settings" onClick={confirmLeaveIfDirty}>
                <ArrowLeft className="w-3.5 h-3.5 mr-1" />
                Back to Settings
              </Link>
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={handleTestPrint}>
              <Printer className="w-3.5 h-3.5 mr-1" />
              {activeTab === 'thermal' ? 'Test thermal' : activeTab === 'a4' ? 'Test A4' : 'Test report'}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-8 font-bold"
              onClick={handleSave}
              disabled={saving || !isDirty}
            >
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
        <div
          className="min-h-0 min-w-0 overflow-y-auto overscroll-contain pr-0.5"
          data-invoice-setup-form
        >
          <div className="flex flex-col gap-2 pb-1">
            <SetupPageIntro>
              Fill shop details first, then pick what shows on the bill. Preview updates on the right — save when it looks right.
            </SetupPageIntro>

            <SetupPanel title="Shop details" description="Name, contact and logo print on every bill.">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <SetupField
                  label="Shop name *"
                  {...getTextCountProps('companyName', companyForm.companyName.length)}
                  className="sm:col-span-2"
                >
                  <Input
                    value={companyForm.companyName}
                    onChange={(e) =>
                      setCompanyForm((prev) => ({
                        ...prev,
                        companyName: clampText('companyName', e.target.value),
                      }))
                    }
                    placeholder="Your shop name"
                    className="h-9"
                  />
                </SetupField>
                <SetupField label="Phone" {...getTextCountProps('phone', companyForm.phone.length)}>
                  <Input
                    value={companyForm.phone}
                    onChange={(e) =>
                      setCompanyForm((prev) => ({
                        ...prev,
                        phone: clampText('phone', e.target.value),
                      }))
                    }
                    placeholder="03xx-xxxxxxx"
                    className="h-9"
                  />
                </SetupField>
                <SetupField label="Email" {...getTextCountProps('email', companyForm.email.length)}>
                  <Input
                    type="email"
                    value={companyForm.email}
                    onChange={(e) =>
                      setCompanyForm((prev) => ({
                        ...prev,
                        email: clampText('email', e.target.value),
                      }))
                    }
                    placeholder="shop@email.com"
                    className="h-9"
                  />
                </SetupField>
                <SetupField
                  label="Address"
                  {...getTextCountProps('address', companyForm.address.length)}
                  className="sm:col-span-2"
                >
                  <Textarea
                    rows={2}
                    value={companyForm.address}
                    onChange={(e) =>
                      setCompanyForm((prev) => ({
                        ...prev,
                        address: clampText('address', e.target.value),
                      }))
                    }
                    placeholder="Shop address"
                    className="min-h-[56px] resize-none"
                  />
                </SetupField>
                <ShopLogoField
                  previewSrc={previewLogo}
                  onPickFile={(dataUrl) => {
                    setLogoPendingDataUrl(dataUrl);
                    setLogoRemoved(false);
                  }}
                  onRemove={() => {
                    setLogoPendingDataUrl(null);
                    setLogoRemoved(true);
                  }}
                  onFileError={(message) => toast({ title: message, variant: 'destructive' })}
                />
                <SetupField
                  label="Footer note"
                  hint="Optional — returns policy, WhatsApp, thank-you line"
                  {...getTextCountProps('footerText', companyForm.footerText.length)}
                  className="sm:col-span-2"
                >
                  <Input
                    value={companyForm.footerText}
                    onChange={(e) =>
                      setCompanyForm((prev) => ({
                        ...prev,
                        footerText: clampText('footerText', e.target.value),
                      }))
                    }
                    placeholder="Returns within 7 days with receipt..."
                    className="h-9"
                  />
                </SetupField>
              </div>
            </SetupPanel>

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
              <SetupPanel
                title="Thermal receipt"
                description="Compact table — one row per item. Amounts only (no Rs symbol)."
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mb-3">
                  <SetupField label="Paper width">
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
                  </SetupField>
                  <SetupField
                    label="Receipt title"
                    {...getTextCountProps('thermalReceiptLabel', templateForm.thermal.receiptLabel.length)}
                  >
                    <Input
                      value={templateForm.thermal.receiptLabel}
                      onChange={(e) =>
                        updateThermal({ receiptLabel: clampText('thermalReceiptLabel', e.target.value) })
                      }
                      placeholder="SALE RECEIPT"
                      className="h-9"
                    />
                  </SetupField>
                  <SetupField
                    label="Header line"
                    {...getTextCountProps('thermalHeaderLine', templateForm.thermal.headerLine.length)}
                    className="sm:col-span-2"
                  >
                    <Input
                      value={templateForm.thermal.headerLine}
                      onChange={(e) =>
                        updateThermal({ headerLine: clampText('thermalHeaderLine', e.target.value) })
                      }
                      placeholder="Optional tagline"
                      className="h-9"
                    />
                  </SetupField>
                  <SetupField
                    label="Thank you message"
                    {...getTextCountProps('thermalThankYouLine', templateForm.thermal.thankYouLine.length)}
                    className="sm:col-span-2"
                  >
                    <Input
                      value={templateForm.thermal.thankYouLine}
                      onChange={(e) =>
                        updateThermal({ thankYouLine: clampText('thermalThankYouLine', e.target.value) })
                      }
                      className="h-9"
                    />
                  </SetupField>
                  <SetupField
                    label="Extra footer"
                    {...getTextCountProps('thermalFooterLine', templateForm.thermal.footerLine.length)}
                    className="sm:col-span-2"
                  >
                    <Input
                      value={templateForm.thermal.footerLine}
                      onChange={(e) =>
                        updateThermal({ footerLine: clampText('thermalFooterLine', e.target.value) })
                      }
                      placeholder="WhatsApp: 03xx..."
                      className="h-9"
                    />
                  </SetupField>
                </div>
                <div className="rounded border border-border overflow-hidden">
                  <div className="bg-muted/50 px-2 py-1 text-[10px] font-bold uppercase text-muted-foreground">
                    Show on receipt
                  </div>
                  <SetupToggleRow
                    label="Logo"
                    checked={templateForm.thermal.showLogo}
                    onCheckedChange={(c) => updateThermal({ showLogo: c })}
                  />
                  <SetupToggleRow
                    label="Address"
                    checked={templateForm.thermal.showAddress}
                    onCheckedChange={(c) => updateThermal({ showAddress: c })}
                  />
                  <SetupToggleRow
                    label="Phone"
                    checked={templateForm.thermal.showPhone}
                    onCheckedChange={(c) => updateThermal({ showPhone: c })}
                  />
                  <SetupToggleRow
                    label="Email"
                    checked={templateForm.thermal.showEmail}
                    onCheckedChange={(c) => updateThermal({ showEmail: c })}
                  />
                  <SetupToggleRow
                    label="Customer name"
                    checked={templateForm.thermal.showCustomer}
                    onCheckedChange={(c) => updateThermal({ showCustomer: c })}
                  />
                  <SetupToggleRow
                    label="Cashier / salesman"
                    checked={templateForm.thermal.showCashierLine || templateForm.thermal.showSalesman}
                    onCheckedChange={(c) => updateThermal({ showCashierLine: c, showSalesman: c })}
                  />
                  <SetupToggleRow
                    label="Payment & change"
                    checked={templateForm.thermal.showPayment}
                    onCheckedChange={(c) => updateThermal({ showPayment: c })}
                  />
                  {templateForm.showBatchExpiry && (
                    <SetupToggleRow
                      label="Batch & expiry lines"
                      hint="Show batch/expiry under each item on thermal"
                      checked={templateForm.thermal.showBatchExpiry}
                      onCheckedChange={(c) => updateThermal({ showBatchExpiry: c })}
                    />
                  )}
                </div>
                {canDirectPrint && (
                  <div className="mt-3">
                    <DirectPrintPanel
                      printers={printers}
                      printerName={templateForm.thermal.printerName}
                      printerHint={selectedPrinterLabel}
                      silentPrint={templateForm.thermal.silentPrint !== false}
                      openCashDrawer={templateForm.thermal.openCashDrawer}
                      cashDrawerAvailable={cashDrawerAvailable}
                      onPrinterChange={(name) => updateThermal({ printerName: name })}
                      onSilentPrintChange={(c) => updateThermal({ silentPrint: c })}
                      onCashDrawerChange={(c) => updateThermal({ openCashDrawer: c })}
                    />
                  </div>
                )}
              </SetupPanel>
            )}

            {activeTab === 'a4' && (
              <SetupPanel title="A4 invoice" description="Full-page invoice from the Invoices screen.">
                <div className="space-y-2.5">
                  <SetupField
                    label="Document title"
                    {...getTextCountProps('a4InvoiceTitle', templateForm.a4.invoiceTitle.length)}
                  >
                    <Input
                      value={templateForm.a4.invoiceTitle}
                      onChange={(e) =>
                        updateA4({ invoiceTitle: clampText('a4InvoiceTitle', e.target.value) })
                      }
                      placeholder="TAX INVOICE"
                      className="h-9"
                    />
                  </SetupField>
                  <div className="rounded border border-border overflow-hidden">
                    <div className="bg-muted/50 px-2 py-1 text-[10px] font-bold uppercase text-muted-foreground">
                      Show on invoice
                    </div>
                    <SetupToggleRow
                      label="Logo"
                      checked={templateForm.a4.showLogo}
                      onCheckedChange={(c) => updateA4({ showLogo: c })}
                    />
                    <SetupToggleRow
                      label="Address"
                      checked={templateForm.a4.showAddress}
                      onCheckedChange={(c) => updateA4({ showAddress: c })}
                    />
                    <SetupToggleRow
                      label="Phone"
                      checked={templateForm.a4.showPhone}
                      onCheckedChange={(c) => updateA4({ showPhone: c })}
                    />
                    <SetupToggleRow
                      label="Email"
                      checked={templateForm.a4.showEmail}
                      onCheckedChange={(c) => updateA4({ showEmail: c })}
                    />
                    <SetupToggleRow
                      label="Customer name"
                      checked={templateForm.a4.showCustomer}
                      onCheckedChange={(c) => updateA4({ showCustomer: c })}
                    />
                    <SetupToggleRow
                      label="Salesman"
                      checked={templateForm.a4.showSalesman}
                      onCheckedChange={(c) => updateA4({ showSalesman: c })}
                    />
                    <SetupToggleRow
                      label="Payment details"
                      checked={templateForm.a4.showPayment}
                      onCheckedChange={(c) => updateA4({ showPayment: c })}
                    />
                    {templateForm.showBatchExpiry && (
                      <SetupToggleRow
                        label="Batch & expiry columns"
                        hint="Batch and expiry next to each item"
                        checked={templateForm.a4.showBatchExpiry}
                        onCheckedChange={(c) => updateA4({ showBatchExpiry: c })}
                      />
                    )}
                  </div>
                </div>
              </SetupPanel>
            )}

            {activeTab === 'report' && (
              <SetupPanel title="A4 sales report" description="Printed from Analytics and reports.">
                <div className="space-y-2.5">
                  <SetupField
                    label="Report title"
                    {...getTextCountProps('reportTitle', templateForm.a4.reportTitle.length)}
                  >
                    <Input
                      value={templateForm.a4.reportTitle}
                      onChange={(e) =>
                        updateA4({ reportTitle: clampText('reportTitle', e.target.value) })
                      }
                      className="h-9"
                    />
                  </SetupField>
                  <SetupField
                    label="Report footer"
                    {...getTextCountProps('reportFooter', templateForm.a4.reportFooter.length)}
                  >
                    <Input
                      value={templateForm.a4.reportFooter}
                      onChange={(e) =>
                        updateA4({ reportFooter: clampText('reportFooter', e.target.value) })
                      }
                      className="h-9"
                    />
                  </SetupField>
                  <div className="rounded border border-border overflow-hidden">
                    <SetupToggleRow
                      label="Show logo on report"
                      checked={templateForm.a4.reportShowLogo}
                      onCheckedChange={(c) => updateA4({ reportShowLogo: c })}
                    />
                  </div>
                </div>
              </SetupPanel>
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
                paperWidth={deferredPaperWidth}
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
          <div className="border-t border-border bg-muted/40 px-3 py-1 min-h-[22px] shrink-0" />
        </aside>
      </div>
    </PageShell>
  );
}
