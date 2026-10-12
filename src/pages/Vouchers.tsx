import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { usePermissions } from '@/hooks/usePermissions';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useToast } from '@/hooks/use-toast';
import { getErrorMessage } from '@/lib/errors';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { ListEmptyRow, ListLoadingOverlay } from '@/components/list';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Receipt, Search, ChevronLeft, ChevronRight, RefreshCw, Printer, FileText } from 'lucide-react';
import { paymentMethodLabel } from '@/lib/paymentSplit';
import { mergePrintTemplate, renderVoucherSlipHtml } from '@/lib/print';
import { renderJsreportHtml, simpleA4ToJsreport } from '@/lib/reportJsreport';
import { reportShopChrome } from '@/lib/reportColumns';

type VoucherRow = {
  id: string;
  voucherType: 'payment' | 'receipt';
  voucherNumber: string;
  partyName: string;
  amount: number;
  method: string;
  notes?: string;
  createdAt: string;
};

const PAGE_SIZE = 100;

export default function Vouchers() {
  const { canAccessPage } = usePermissions();
  const { formatAmount, formatDate, timezone, shopType } = useShopLocale();
  const { settings, logoUrl, settingsReady } = usePrintAssets();
  const { toast } = useToast();
  const [q, setQ] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'payment' | 'receipt'>('all');
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<VoucherRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewTitle, setPreviewTitle] = useState('Voucher');
  const [previewVariant, setPreviewVariant] = useState<'a4' | 'thermal'>('thermal');
  const [previewLoading, setPreviewLoading] = useState(false);
  const reqRef = useRef(0);

  const printTpl = mergePrintTemplate(settings?.templateConfig);
  const thermalWidth = printTpl.thermal.paperWidth === '58mm' ? '58mm' : '80mm';

  const load = useCallback(async () => {
    const req = ++reqRef.current;
    setLoading(true);
    try {
      const res = (await api.getVouchersPage({
        q: q.trim() || undefined,
        type: typeFilter === 'all' ? '' : typeFilter,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      })) as { items?: VoucherRow[]; total?: number };
      if (req !== reqRef.current) return;
      const next = Array.isArray(res.items) ? res.items : [];
      setItems(next);
      setTotal(Number(res.total) || 0);
    } catch (err) {
      if (req !== reqRef.current) return;
      toast({ title: 'Could not load vouchers', description: getErrorMessage(err), variant: 'destructive' });
    } finally {
      if (req === reqRef.current) setLoading(false);
    }
  }, [q, typeFilter, page, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const needSettings = () => {
    if (!settingsReady || !settings) {
      toast({
        title: 'Shop settings not loaded',
        description: 'Wait a moment and try print again.',
        variant: 'destructive',
      });
      return true;
    }
    return false;
  };

  const handlePrintSlip = (row: VoucherRow) => {
    if (needSettings() || !settings) return;
    const title = row.voucherType === 'payment' ? 'Payment Voucher' : 'Receipt Voucher';
    setPreviewTitle(`${title} ${row.voucherNumber}`);
    setPreviewVariant('thermal');
    setPreviewHtml(
      renderVoucherSlipHtml(
        row,
        settings,
        paymentMethodLabel(row.method),
        formatDate(row.createdAt, 'datetime'),
        logoUrl
      )
    );
    setPreviewOpen(true);
  };

  const handlePrintA4 = async (row: VoucherRow) => {
    if (needSettings()) return;
    const title = row.voucherType === 'payment' ? 'Payment Voucher' : 'Receipt Voucher';
    setPreviewTitle(`${title} ${row.voucherNumber}`);
    setPreviewVariant('a4');
    setPreviewHtml('');
    setPreviewOpen(true);
    setPreviewLoading(true);
    try {
      const html = await renderJsreportHtml(
        simpleA4ToJsreport({
          title,
          ...reportShopChrome(settings, shopType, logoUrl),
          subtitle: `${row.voucherNumber} · ${formatDate(row.createdAt, 'datetime')}`,
          kpis: [
            { label: row.voucherType === 'payment' ? 'Paid to' : 'Received from', value: row.partyName },
            { label: 'Amount', value: formatAmount(row.amount) },
            { label: 'Method', value: paymentMethodLabel(row.method) },
          ],
          fileStem: row.voucherType === 'payment' ? 'Payment-Voucher' : 'Receipt-Voucher',
          fileId: row.voucherNumber,
          timezone,
          columns: [
            { key: 'field', label: 'Particulars' },
            { key: 'value', label: 'Detail' },
          ],
          rows: [
            { field: 'Voucher #', value: row.voucherNumber },
            { field: 'Type', value: row.voucherType === 'payment' ? 'Supplier payment' : 'Customer receipt' },
            { field: row.voucherType === 'payment' ? 'Paid to' : 'Received from', value: row.partyName },
            { field: 'Amount', value: formatAmount(row.amount) },
            { field: 'Method', value: paymentMethodLabel(row.method) },
            { field: 'Date', value: formatDate(row.createdAt, 'datetime') },
            { field: 'Notes', value: row.notes?.trim() || '—' },
          ],
        })
      );
      setPreviewHtml(html);
    } catch (err) {
      setPreviewOpen(false);
      toast({ title: 'Preview failed', description: getErrorMessage(err), variant: 'destructive' });
    } finally {
      setPreviewLoading(false);
    }
  };

  if (!canAccessPage('payables') && !canAccessPage('credit')) {
    return (
      <PageShell>
        <p className="text-sm text-muted-foreground p-4">You do not have access to payment vouchers.</p>
      </PageShell>
    );
  }

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Payment Vouchers"
        icon={Receipt}
        subtitle="Supplier payments and customer credit receipts"
        actions={
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-3.5 w-3.5 mr-1" />
            Refresh
          </Button>
        }
      />

      <div className="shrink-0 rounded-md border bg-card p-2.5">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <div className="relative col-span-2">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={q}
              onChange={(e) => {
                setPage(0);
                setQ(e.target.value);
              }}
              placeholder="Search voucher # / party…"
              className="h-9 pl-8"
            />
          </div>
          <Select
            value={typeFilter}
            onValueChange={(v) => {
              setPage(0);
              setTypeFilter(v as typeof typeFilter);
            }}
          >
            <SelectTrigger className="h-9">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              <SelectItem value="payment">Supplier payment</SelectItem>
              <SelectItem value="receipt">Customer receipt</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-md border bg-card">
        {loading && <ListLoadingOverlay />}
        <div className="flex shrink-0 items-center justify-between border-b bg-muted/50 px-3 py-1.5">
          <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Voucher Register</span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {total === 0 ? '0' : `${page * PAGE_SIZE + 1}–${Math.min((page + 1) * PAGE_SIZE, total)} of ${total}`}
          </span>
        </div>
        <div className="app-h-scroll min-h-0 flex-1">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="h-8 text-xs">Voucher #</TableHead>
                <TableHead className="h-8 text-xs">Type</TableHead>
                <TableHead className="h-8 text-xs">Party</TableHead>
                <TableHead className="h-8 text-xs">Method</TableHead>
                <TableHead className="h-8 text-right text-xs">Amount</TableHead>
                <TableHead className="h-8 text-xs">Date</TableHead>
                <TableHead className="h-8 w-[120px] text-xs text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.length === 0 && !loading ? (
                <ListEmptyRow colSpan={7} message="No vouchers match your filters." />
              ) : (
                items.map((row) => (
                  <TableRow key={`${row.voucherType}-${row.id}`}>
                    <TableCell className="py-1.5 font-mono text-xs font-semibold">{row.voucherNumber}</TableCell>
                    <TableCell className="py-1.5">
                      <Badge
                        variant="outline"
                        className={
                          row.voucherType === 'payment'
                            ? 'h-5 text-[10px] bg-orange-500/10 text-orange-800 border-orange-500/30'
                            : 'h-5 text-[10px] bg-emerald-500/10 text-emerald-800 border-emerald-500/30'
                        }
                      >
                        {row.voucherType === 'payment' ? 'Payment' : 'Receipt'}
                      </Badge>
                    </TableCell>
                    <TableCell className="py-1.5 text-sm font-medium truncate max-w-[180px]">{row.partyName}</TableCell>
                    <TableCell className="py-1.5 text-xs">{paymentMethodLabel(row.method)}</TableCell>
                    <TableCell className="py-1.5 text-right font-semibold tabular-nums">{formatAmount(row.amount)}</TableCell>
                    <TableCell className="py-1.5 text-xs whitespace-nowrap">{formatDate(row.createdAt, 'datetime')}</TableCell>
                    <TableCell className="py-1.5">
                      <div className="flex items-center justify-end gap-0.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() => handlePrintSlip(row)}
                          title="Print slip"
                        >
                          <Printer className="h-3.5 w-3.5 mr-1" />
                          Slip
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs"
                          onClick={() => void handlePrintA4(row)}
                          title="Print A4"
                        >
                          <FileText className="h-3.5 w-3.5 mr-1" />
                          A4
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
        <div className="shrink-0 flex items-center justify-between gap-2 border-t bg-muted/40 px-2 py-1">
          <span className="text-xs text-muted-foreground">
            Page {page + 1} of {totalPages}
          </span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7"
              disabled={loading || page <= 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7"
              disabled={loading || page >= totalPages - 1}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title={previewTitle}
        html={previewHtml}
        variant={previewVariant}
        paperWidth={thermalWidth}
        loading={previewLoading}
      />
    </PageShell>
  );
}
