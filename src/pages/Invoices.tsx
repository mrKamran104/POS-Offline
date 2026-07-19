import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { usePOS } from '@/contexts/POSContext';
import { useEnsurePOSData } from '@/hooks/useEnsurePOSData';
import { usePermissions } from '@/hooks/usePermissions';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { printThermalReceipt, printA4Invoice } from '@/lib/print';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Search,
  Printer,
  Trash2,
  FileText,
  AlertTriangle,
  RefreshCw,
  ShoppingCart,
  Eye,
  Download,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { Invoice } from '@/types/pos';
import { cn } from '@/lib/utils';

type DatePreset = 'today' | 'week' | 'month' | 'all' | 'custom';

function escapeCsvCell(value: string | number | undefined | null): string {
  const s = value == null ? '' : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export default function Invoices() {
  useEnsurePOSData('invoices');
  const navigate = useNavigate();
  const { invoices, deleteInvoice, refreshData } = usePOS();
  const { can, canViewProfit } = usePermissions();
  const { settings, logoUrl } = usePrintAssets();
  const { formatMoney, formatDate, isToday, isThisWeek, dateKey, todayKey, isInRange, isInMonth, nowParts } =
    useShopLocale();
  const { toast } = useToast();

  const [searchTerm, setSearchTerm] = useState('');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deleteDialog, setDeleteDialog] = useState<Invoice | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const filteredInvoices = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const parts = nowParts();

    return invoices
      .filter((invoice) => {
        const matchSearch =
          !term ||
          invoice.invoiceNumber.toLowerCase().includes(term) ||
          invoice.customerName.toLowerCase().includes(term) ||
          (invoice.notes || '').toLowerCase().includes(term);

        let matchDate = true;
        if (datePreset === 'today') matchDate = isToday(invoice.createdAt);
        else if (datePreset === 'week') matchDate = isThisWeek(invoice.createdAt);
        else if (datePreset === 'month') {
          matchDate = isInMonth(invoice.createdAt, parts.year, parts.month);
        } else if (datePreset === 'custom' && fromDate && toDate) {
          matchDate = isInRange(invoice.createdAt, fromDate, toDate);
        }

        return matchSearch && matchDate;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [
    invoices,
    searchTerm,
    datePreset,
    fromDate,
    toDate,
    isToday,
    isThisWeek,
    isInMonth,
    isInRange,
    nowParts,
  ]);

  const selected = useMemo(
    () => filteredInvoices.find((i) => i.id === selectedId) || null,
    [filteredInvoices, selectedId]
  );

  const summary = useMemo(() => {
    const count = filteredInvoices.length;
    const sales = filteredInvoices.reduce((s, i) => s + i.total, 0);
    const discount = filteredInvoices.reduce((s, i) => s + i.discount, 0);
    const profit = filteredInvoices.reduce((s, i) => s + i.profit, 0);
    const items = filteredInvoices.reduce(
      (s, i) => s + i.items.reduce((q, line) => q + line.quantity, 0),
      0
    );
    return { count, sales, discount, profit, items };
  }, [filteredInvoices]);

  const handleExportCsv = () => {
    const headers = [
      'invoiceNumber',
      'date',
      'customer',
      'subtotal',
      'discount',
      'total',
      'profit',
      'salesman',
      'remarks',
    ];
    const lines = [
      headers.join(','),
      ...filteredInvoices.map((inv) =>
        [
          escapeCsvCell(inv.invoiceNumber),
          escapeCsvCell(inv.createdAt),
          escapeCsvCell(inv.customerName),
          escapeCsvCell(inv.subtotal),
          escapeCsvCell(inv.discount),
          escapeCsvCell(inv.total),
          escapeCsvCell(inv.profit),
          escapeCsvCell(inv.salesman || ''),
          escapeCsvCell(inv.notes || ''),
        ].join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sale-register-${todayKey()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: 'CSV exported', description: `${filteredInvoices.length} invoices` });
  };

  const handlePrintReceipt = (invoice: Invoice) => {
    if (!printThermalReceipt(invoice, settings, logoUrl)) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups for this app, then try again.',
        variant: 'destructive',
      });
      return;
    }
    toast({ title: 'Thermal receipt sent to print' });
  };

  const handlePrintA4 = (invoice: Invoice) => {
    if (!printA4Invoice(invoice, settings, logoUrl)) {
      toast({
        title: 'Print blocked',
        description: 'Allow pop-ups for this app, then try again.',
        variant: 'destructive',
      });
      return;
    }
    toast({ title: 'A4 invoice opened for print' });
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshData();
      toast({ title: 'Sale register refreshed' });
    } finally {
      setRefreshing(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteDialog) return;
    setDeleting(true);
    try {
      await deleteInvoice(deleteDialog.id);
      await refreshData();
      toast({ title: 'Invoice deleted', description: 'Stock restored to item master.' });
      if (selectedId === deleteDialog.id) setSelectedId(null);
      setDeleteDialog(null);
    } catch {
      toast({ title: 'Failed to delete invoice', variant: 'destructive' });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Sale Register"
        icon={FileText}
        subtitle="Select a bill for print / delete · Double-click for receipt"
        actions={
          <>
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => navigate('/pos')}>
            <ShoppingCart className="h-3.5 w-3.5 mr-1" />
            New Sale
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8"
            onClick={handleRefresh}
            disabled={refreshing}
          >
            <RefreshCw className={cn('h-3.5 w-3.5 mr-1', refreshing && 'animate-spin')} />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8"
            onClick={handleExportCsv}
            disabled={filteredInvoices.length === 0}
          >
            <Download className="h-3.5 w-3.5 mr-1" />
            Export CSV
          </Button>
          </>
        }
      />

      {/* Filters */}
      <div className="shrink-0 rounded-md border bg-card p-2.5">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
          <div className="col-span-2 space-y-1">
            <Label className="text-[11px] font-semibold uppercase text-muted-foreground">
              Search
            </Label>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Invoice no. / customer / remarks..."
                className="h-9 pl-8"
              />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold uppercase text-muted-foreground">Period</Label>
            <Select
              value={datePreset}
              onValueChange={(v) => {
                const preset = v as DatePreset;
                setDatePreset(preset);
                if (preset === 'custom' && !fromDate) {
                  setFromDate(todayKey());
                  setToDate(todayKey());
                }
              }}
            >
              <SelectTrigger className="h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Dates</SelectItem>
                <SelectItem value="today">Today</SelectItem>
                <SelectItem value="week">This Week</SelectItem>
                <SelectItem value="month">This Month</SelectItem>
                <SelectItem value="custom">Custom Range</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {datePreset === 'custom' && (
            <>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold uppercase text-muted-foreground">From</Label>
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="h-9"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold uppercase text-muted-foreground">To</Label>
                <Input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="h-9"
                />
              </div>
            </>
          )}
        </div>
      </div>

      {/* Summary strip */}
      <div className="shrink-0 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Bills</p>
          <p className="text-lg font-bold tabular-nums">{summary.count}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Net Sales</p>
          <p className="text-lg font-bold tabular-nums text-primary">{formatMoney(summary.sales)}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Discount</p>
          <p className="text-lg font-bold tabular-nums">{formatMoney(summary.discount)}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">
            {canViewProfit ? 'Gross Profit' : 'Items Sold'}
          </p>
          <p className="text-lg font-bold tabular-nums text-emerald-600">
            {canViewProfit ? formatMoney(summary.profit) : summary.items}
          </p>
        </div>
      </div>

      {/* Master-detail */}
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[1.2fr_1fr]">
        {/* Invoice list */}
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="flex shrink-0 items-center justify-between border-b bg-muted/50 px-3 py-1.5">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Invoice List
            </span>
            <span className="text-xs text-muted-foreground">
              Showing <b className="text-foreground">{filteredInvoices.length}</b>
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Invoice #</TableHead>
                  <TableHead className="h-8 text-xs">Date / Time</TableHead>
                  <TableHead className="h-8 text-xs">Customer</TableHead>
                  <TableHead className="h-8 text-center text-xs">Items</TableHead>
                  <TableHead className="h-8 text-right text-xs">Net Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredInvoices.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="h-28 text-center text-sm text-muted-foreground">
                      No invoices found. Create sales from POS.
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredInvoices.map((invoice) => (
                    <TableRow
                      key={invoice.id}
                      onClick={() => setSelectedId(invoice.id)}
                      onDoubleClick={() => handlePrintReceipt(invoice)}
                      className={cn(
                        'cursor-pointer text-sm',
                        selectedId === invoice.id && 'bg-primary/10 hover:bg-primary/15'
                      )}
                    >
                      <TableCell className="py-1.5 font-mono text-xs font-semibold">
                        {invoice.invoiceNumber}
                      </TableCell>
                      <TableCell className="py-1.5 text-xs text-muted-foreground whitespace-nowrap">
                        {formatDate(invoice.createdAt, 'datetime')}
                      </TableCell>
                      <TableCell className="py-1.5 font-medium truncate max-w-[140px]">
                        {invoice.customerName}
                      </TableCell>
                      <TableCell className="py-1.5 text-center tabular-nums">
                        {invoice.items.length}
                      </TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatMoney(invoice.total)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>

        {/* Bill detail */}
        <div className="flex min-h-0 min-w-0 flex-col rounded-md border bg-card overflow-hidden">
          <div className="border-b bg-muted/50 px-3 py-1.5 flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
              Bill Detail
            </span>
            {selected && (
              <Badge variant="outline" className="font-mono text-[10px]">
                {selected.invoiceNumber}
              </Badge>
            )}
          </div>

          {!selected ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-muted-foreground">
              <Eye className="h-8 w-8 opacity-40" />
              <p className="text-sm font-medium">Select an invoice</p>
              <p className="text-xs text-center">Click a row to view bill detail. Double-click to print receipt.</p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 border-b p-3 text-sm">
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Customer</p>
                  <p className="font-semibold truncate">{selected.customerName}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] uppercase text-muted-foreground">Date</p>
                  <p className="font-medium text-xs">{formatDate(selected.createdAt, 'long')}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase text-muted-foreground">Net Total</p>
                  <p className="text-lg font-black text-primary tabular-nums">
                    {formatMoney(selected.total)}
                  </p>
                </div>
                {selected.notes && (
                  <div className="text-right">
                    <p className="text-[10px] uppercase text-muted-foreground">Remarks</p>
                    <p className="font-medium text-xs line-clamp-2">{selected.notes}</p>
                  </div>
                )}
              </div>

              <div className="min-h-0 flex-1 overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="h-8 w-8 text-xs">#</TableHead>
                      <TableHead className="h-8 text-xs">Item</TableHead>
                      <TableHead className="h-8 text-center text-xs">Qty</TableHead>
                      <TableHead className="h-8 text-right text-xs">Rate</TableHead>
                      <TableHead className="h-8 text-right text-xs">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {selected.items.map((item, idx) => (
                      <TableRow key={`${item.productId}-${idx}`} className="text-sm">
                        <TableCell className="py-1 text-xs text-muted-foreground">{idx + 1}</TableCell>
                        <TableCell className="py-1 font-medium">{item.productName}</TableCell>
                        <TableCell className="py-1 text-center tabular-nums">{item.quantity}</TableCell>
                        <TableCell className="py-1 text-right tabular-nums">
                          {formatMoney(item.sellingPrice)}
                        </TableCell>
                        <TableCell className="py-1 text-right font-semibold tabular-nums">
                          {formatMoney(item.total)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="border-t bg-muted/30 p-3 space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span className="tabular-nums font-medium">{formatMoney(selected.subtotal)}</span>
                </div>
                {selected.discount > 0 && (
                  <div className="flex justify-between text-destructive">
                    <span>Discount</span>
                    <span className="tabular-nums">-{formatMoney(selected.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t pt-1.5 font-bold">
                  <span>Net Total</span>
                  <span className="text-primary tabular-nums">{formatMoney(selected.total)}</span>
                </div>
                {canViewProfit && (
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Gross Profit</span>
                    <span className="text-emerald-600 font-semibold tabular-nums">
                      {formatMoney(selected.profit)}
                    </span>
                  </div>
                )}
                {selected.notes && (
                  <p className="text-[11px] text-muted-foreground pt-1 border-t">{selected.notes}</p>
                )}
                <div className="flex flex-wrap gap-1.5 pt-2">
                  <Button
                    size="sm"
                    className="h-8"
                    onClick={() => handlePrintReceipt(selected)}
                  >
                    <Printer className="h-3.5 w-3.5 mr-1" />
                    Receipt
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-8"
                    onClick={() => handlePrintA4(selected)}
                  >
                    <FileText className="h-3.5 w-3.5 mr-1" />
                    A4
                  </Button>
                  {can('invoices.delete') && (
                    <Button
                      size="sm"
                      variant="destructive"
                      className="h-8"
                      onClick={() => setDeleteDialog(selected)}
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" />
                      Delete
                    </Button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <HotkeyBar hint={`Sale Register · ${dateKey(new Date())}`}>
        <Hotkey keys="Click" label="Select bill" />
        <Hotkey keys="Dbl-Click" label="Print receipt" />
      </HotkeyBar>

      <Dialog open={!!deleteDialog} onOpenChange={(open) => !open && setDeleteDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <AlertTriangle className="w-5 h-5" />
              Delete Invoice
            </DialogTitle>
            <DialogDescription>
              Delete invoice <strong>{deleteDialog?.invoiceNumber}</strong>? Stock will be restored
              to item master. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteDialog(null)} disabled={deleting}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={handleDelete} disabled={deleting}>
              {deleting ? 'Deleting...' : 'Delete Invoice'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PageShell>
  );
}
