import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
import { Loader2, Trash2, RotateCcw, Download } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { useShopLocale } from '@/hooks/useShopLocale';
import { getErrorMessage } from '@/lib/errors';
import { downloadCsv, todayCsvStamp } from '@/lib/csvExport';
import { formatLooseStockDisplay } from '@/lib/looseStock';

export type ExpiryLossRow = {
  id: string;
  source: 'disposal' | 'supplier_return';
  date: string;
  ref: string;
  productId: string;
  productName: string;
  batchNo?: string;
  expiryDate?: string | null;
  qty: number;
  stripQty?: number;
  looseQty?: number;
  unitCost: number;
  value: number;
  supplierName?: string;
  purchaseNumber?: string;
  notes?: string;
};

export type ExpiryLossData = {
  from: string | null;
  to: string | null;
  rows: ExpiryLossRow[];
  totals: {
    disposalQty: number;
    disposalLoss: number;
    returnQty: number;
    returnValue: number;
    rowCount: number;
  };
};

const SOURCE_LABELS: Record<string, string> = {
  all: 'All events',
  disposal: 'Expired disposal',
  supplier_return: 'Supplier return',
};

function formatExpiryLossQty(r: ExpiryLossRow): string {
  const strips = Number(r.stripQty) || 0;
  const loose = Number(r.looseQty) || 0;
  if (strips > 0 || loose > 0) {
    // pack only gates Str+Tab formatting; strip/loose already broken out
    return formatLooseStockDisplay(strips, loose, 2, 'Tab');
  }
  return String(r.qty ?? 0);
}

type Props = {
  canViewCostPrice: boolean;
};

export function ExpiryLossReportPanel({ canViewCostPrice }: Props) {
  const { formatMoney, formatDate, todayKey, monthStartKey, timezone } = useShopLocale();
  const { toast } = useToast();
  const [from, setFrom] = useState(() => monthStartKey());
  const [to, setTo] = useState(() => todayKey());
  const [source, setSource] = useState<'all' | 'disposal' | 'supplier_return'>('all');
  const [data, setData] = useState<ExpiryLossData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = (await api.getExpiryLossReport({
        from: from || undefined,
        to: to || undefined,
        source: source === 'all' ? undefined : source,
        tz: timezone,
      })) as ExpiryLossData;
      setData(res);
    } catch (error: unknown) {
      toast({
        title: 'Failed to load expiry loss report',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [from, to, source, timezone, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const rows = data?.rows || [];

  const handleExport = () => {
    if (!rows.length) return;
    const n = downloadCsv(
      `expiry-loss-${todayCsvStamp()}.csv`,
      [
        { key: 'date', label: 'Date' },
        { key: 'source', label: 'Type' },
        { key: 'ref', label: 'Ref' },
        { key: 'productName', label: 'Item' },
        { key: 'batchNo', label: 'Batch' },
        { key: 'expiryDate', label: 'Expiry' },
        { key: 'qty', label: 'Qty' },
        ...(canViewCostPrice
          ? [
              { key: 'unitCost', label: 'Unit cost' },
              { key: 'value', label: 'Value' },
            ]
          : []),
        { key: 'supplierName', label: 'Supplier' },
        { key: 'notes', label: 'Notes' },
      ],
      rows.map((r) => ({
        date: String(r.date).slice(0, 10),
        source: r.source === 'disposal' ? 'Disposal' : 'Supplier return',
        ref: r.ref,
        productName: r.productName,
        batchNo: r.batchNo || '',
        expiryDate: r.expiryDate ? String(r.expiryDate).slice(0, 10) : '',
        qty: formatExpiryLossQty(r),
        unitCost: canViewCostPrice ? r.unitCost : '',
        value: canViewCostPrice ? r.value : '',
        supplierName: r.supplierName || '',
        notes: r.notes || '',
      }))
    );
    toast({ title: 'CSV exported', description: `${n} row(s)` });
  };

  return (
    <>
      <div className="shrink-0 rounded-md border bg-card p-3 space-y-2">
        <div className="flex flex-wrap gap-2 items-end">
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">From</Label>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="h-9 w-[150px]" />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">To</Label>
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="h-9 w-[150px]" />
          </div>
          <div className="flex flex-col gap-1">
            <Label className="text-xs font-semibold">Event type</Label>
            <Select value={source} onValueChange={(v) => setSource(v as typeof source)}>
              <SelectTrigger className="h-9 w-[170px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{SOURCE_LABELS.all}</SelectItem>
                <SelectItem value="disposal">{SOURCE_LABELS.disposal}</SelectItem>
                <SelectItem value="supplier_return">{SOURCE_LABELS.supplier_return}</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button type="button" size="sm" variant="outline" className="h-9" onClick={() => void load()}>
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-9"
            disabled={!rows.length}
            onClick={handleExport}
          >
            <Download className="h-3.5 w-3.5 mr-1" />
            Export CSV
          </Button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          Tracks expired stock write-offs and batch-wise supplier returns. Manager overrides are in{' '}
          <Link to="/audit-report" className="font-medium text-primary hover:underline">
            Audit Report
          </Link>
          .
        </p>
      </div>

      {data && (
        <div className="flex flex-wrap gap-1.5 shrink-0">
          <Badge variant="secondary" className="h-7 tabular-nums">
            Events {data.totals.rowCount}
          </Badge>
          {/* Disposal qty is tablet-equivalent (strips × pack + loose tabs), return qty is
              purchase-unit (strip) count — different products/basis, so these two totals
              are not directly comparable and must never be added together. */}
          <Badge
            variant="outline"
            className="h-7 tabular-nums gap-1"
            title="Sum of tablets for strip items + units for non-strip items"
          >
            <Trash2 className="h-3 w-3 text-destructive" />
            Disposed {Math.round(data.totals.disposalQty * 100) / 100} tab-equiv.
            {canViewCostPrice && ` · ${formatMoney(data.totals.disposalLoss)}`}
          </Badge>
          <Badge
            variant="outline"
            className="h-7 tabular-nums gap-1"
            title="Sum of purchase strips/units returned to supplier"
          >
            <RotateCcw className="h-3 w-3" />
            Returned {Math.round(data.totals.returnQty * 100) / 100} strip-equiv.
            {canViewCostPrice && ` · ${formatMoney(data.totals.returnValue)}`}
          </Badge>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col rounded-md border overflow-hidden bg-card">
        <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
          Expiry loss & supplier returns
        </div>
        <div className="app-h-scroll min-h-0 flex-1">
          {loading ? (
            <div className="flex h-24 items-center justify-center">
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Date</TableHead>
                  <TableHead className="h-8 text-xs">Type</TableHead>
                  <TableHead className="h-8 text-xs">Ref</TableHead>
                  <TableHead className="h-8 text-xs">Item</TableHead>
                  <TableHead className="h-8 text-xs hidden md:table-cell">Batch</TableHead>
                  <TableHead className="h-8 text-xs hidden sm:table-cell">Expiry</TableHead>
                  <TableHead className="h-8 text-xs text-right">Qty</TableHead>
                  {canViewCostPrice && (
                    <TableHead className="h-8 text-xs text-right">Value</TableHead>
                  )}
                  <TableHead className="h-8 text-xs hidden lg:table-cell">Supplier</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!rows.length ? (
                  <TableRow>
                    <TableCell
                      colSpan={canViewCostPrice ? 9 : 8}
                      className="h-20 text-center text-sm text-muted-foreground"
                    >
                      No expiry disposals or supplier returns in this period.
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((r) => (
                    <TableRow key={r.id} className="text-sm">
                      <TableCell className="py-1.5 text-xs tabular-nums">
                        {formatDate(r.date, 'short')}
                      </TableCell>
                      <TableCell className="py-1.5">
                        <Badge
                          variant={r.source === 'disposal' ? 'destructive' : 'secondary'}
                          className="text-[10px] h-5 font-normal"
                        >
                          {r.source === 'disposal' ? 'Disposal' : 'Return'}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-1.5 font-mono text-xs">{r.ref}</TableCell>
                      <TableCell className="py-1.5 font-medium">{r.productName}</TableCell>
                      <TableCell className="py-1.5 font-mono text-xs hidden md:table-cell">
                        {r.batchNo || '—'}
                      </TableCell>
                      <TableCell className="py-1.5 text-xs tabular-nums hidden sm:table-cell">
                        {r.expiryDate
                          ? formatDate(String(r.expiryDate).slice(0, 10), 'date')
                          : '—'}
                      </TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums">
                        {formatExpiryLossQty(r)}
                      </TableCell>
                      {canViewCostPrice && (
                        <TableCell className="py-1.5 text-right tabular-nums">
                          {formatMoney(r.value)}
                        </TableCell>
                      )}
                      <TableCell className="py-1.5 text-xs text-muted-foreground hidden lg:table-cell">
                        {r.supplierName || '—'}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </div>
      </div>
    </>
  );
}
