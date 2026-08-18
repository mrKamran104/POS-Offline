import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useShopLocale } from '@/hooks/useShopLocale';
import { useToast } from '@/hooks/use-toast';
import { getErrorMessage } from '@/lib/errors';
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { Button } from '@/components/ui/button';
import { ListEmptyRow, ListLoadingOverlay } from '@/components/list';
import { useNavigate } from 'react-router-dom';
import { ChevronLeft, ChevronRight, History } from 'lucide-react';
import type { Product } from '@/types/pos';

type SaleLine = {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  quantity: number;
  sellingPrice: number;
  lineTotal: number;
  lineDiscount?: number;
  saleUnit?: string;
  createdAt: string;
};

type Props = {
  product: Product | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const PAGE_SIZE = 50;

export function ProductSaleHistoryDialog({ product, open, onOpenChange }: Props) {
  const { formatAmount, formatDate } = useShopLocale();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [items, setItems] = useState<SaleLine[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const reqRef = useRef(0);

  const load = useCallback(async () => {
    if (!product?.id || !open) return;
    const req = ++reqRef.current;
    setLoading(true);
    try {
      const res = (await api.getProductSaleLines(product.id, {
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      })) as { items?: SaleLine[]; total?: number };
      if (req !== reqRef.current) return;
      setItems(Array.isArray(res.items) ? res.items : []);
      setTotal(Number(res.total) || 0);
    } catch (err) {
      if (req !== reqRef.current) return;
      toast({ title: 'Could not load sale history', description: getErrorMessage(err), variant: 'destructive' });
    } finally {
      if (req === reqRef.current) setLoading(false);
    }
  }, [product?.id, open, page, toast]);

  useEffect(() => {
    if (!open) return;
    setPage(0);
  }, [open, product?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col gap-0 p-0 overflow-hidden">
        <DialogHeader className="border-b px-4 py-3 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <History className="h-4 w-4" />
            Sale history — {product?.name || 'Product'}
          </DialogTitle>
          <DialogDescription>
            Recent invoice lines for this item (newest first).{' '}
            {product?.id ? (
              <button
                type="button"
                className="text-primary underline-offset-2 hover:underline"
                onClick={() => {
                  onOpenChange(false);
                  navigate(`/stock-report?mode=ledger&productId=${encodeURIComponent(product.id)}`);
                }}
              >
                Open stock ledger
              </button>
            ) : null}
          </DialogDescription>
        </DialogHeader>
        <div className="relative min-h-0 flex-1 overflow-hidden">
          {loading && <ListLoadingOverlay />}
          <div className="app-h-scroll max-h-[min(60vh,520px)]">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="h-8 text-xs">Bill #</TableHead>
                  <TableHead className="h-8 text-xs">Customer</TableHead>
                  <TableHead className="h-8 text-xs">Date</TableHead>
                  <TableHead className="h-8 text-right text-xs">Qty</TableHead>
                  <TableHead className="h-8 text-right text-xs">Rate</TableHead>
                  <TableHead className="h-8 text-right text-xs">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.length === 0 && !loading ? (
                  <ListEmptyRow colSpan={6} message="No sales recorded for this item yet." />
                ) : (
                  items.map((row) => (
                    <TableRow key={`${row.invoiceId}-${row.createdAt}-${row.quantity}`}>
                      <TableCell className="py-1.5 font-mono text-xs">{row.invoiceNumber}</TableCell>
                      <TableCell className="py-1.5 text-sm truncate max-w-[140px]">{row.customerName}</TableCell>
                      <TableCell className="py-1.5 text-xs whitespace-nowrap">
                        {formatDate(row.createdAt, 'datetime')}
                      </TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums text-xs">
                        {row.quantity}
                        {row.saleUnit === 'loose' ? ' tab' : ''}
                      </TableCell>
                      <TableCell className="py-1.5 text-right tabular-nums text-xs">
                        {formatAmount(row.sellingPrice)}
                      </TableCell>
                      <TableCell className="py-1.5 text-right font-semibold tabular-nums text-xs">
                        {formatAmount(row.lineTotal)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
        {total > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t px-3 py-2 text-xs text-muted-foreground">
            <span>
              Page {page + 1} / {pageCount}
            </span>
            <div className="flex gap-1">
              <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={page <= 0} onClick={() => setPage((p) => p - 1)}>
                <ChevronLeft className="h-3.5 w-3.5" />
              </Button>
              <Button type="button" size="icon" variant="ghost" className="h-7 w-7" disabled={page + 1 >= pageCount} onClick={() => setPage((p) => p + 1)}>
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
