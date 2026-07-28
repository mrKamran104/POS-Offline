import { getErrorMessage } from '@/lib/errors';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Loader2, Eye, RefreshCw, ScrollText, ChevronLeft, ChevronRight } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { buildSimpleA4TableHtml } from '@/lib/print';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 50;

type AuditRow = {
  id: string;
  createdAt: string;
  userId: string | null;
  userName: string;
  action: string;
  entity: string;
  entityId: string | null;
  summary: string;
  meta: unknown;
};

type AuditData = {
  from: string | null;
  to: string | null;
  rows: AuditRow[];
  count: number;
  total?: number;
  limit?: number;
  offset?: number;
};

const ENTITY_OPTIONS = [
  '',
  'invoice',
  'return',
  'purchase',
  'purchase_return',
  'product',
  'customer',
  'supplier',
  'expense',
  'stock_adjustment',
  'credit_payment',
  'supplier_payment',
  'quotation',
  'day_close',
  'price_list',
  'invoice_settings',
  'about_settings',
  'user',
  'session',
];

const ACTION_OPTIONS = [
  '',
  'create',
  'update',
  'delete',
  'login',
  'convert',
  'override',
];

function formatMeta(meta: unknown): string {
  if (meta == null || meta === '') return '—';
  try {
    return JSON.stringify(meta, null, 2);
  } catch {
    return String(meta);
  }
}

export default function AuditReport() {
  const { formatDate, todayKey, monthStartKey, timezone } = useShopLocale();
  const { settings } = usePrintAssets();
  const { toast } = useToast();
  const [from, setFrom] = useState(() => monthStartKey());
  const [to, setTo] = useState(() => todayKey());
  const [entity, setEntity] = useState('');
  const [action, setAction] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(0);
  const [data, setData] = useState<AuditData | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');

  // Guards against a stale (superseded) request overwriting fresher data when the
  // user changes filters again before the first response arrives.
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setSelectedId(null);
    try {
      const result = (await api.getAuditReport({
        from: from || undefined,
        to: to || undefined,
        entity: entity || undefined,
        action: action || undefined,
        q: q.trim() || undefined,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
        tz: timezone,
      })) as AuditData;
      if (requestIdRef.current === requestId) setData(result);
    } catch (error: unknown) {
      if (requestIdRef.current === requestId) {
        toast({
          title: 'Failed to load audit trail',
          description: getErrorMessage(error),
          variant: 'destructive',
        });
      }
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  }, [from, to, entity, action, q, page, timezone, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  const userNames = useMemo(() => {
    const set = new Set<string>();
    for (const r of data?.rows || []) {
      const n = (r.userName || '').trim();
      if (n) set.add(n);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data]);

  const filteredRows = useMemo(() => {
    const rows = data?.rows || [];
    if (!userFilter) return rows;
    return rows.filter((r) => (r.userName || '') === userFilter);
  }, [data, userFilter]);

  const total = typeof data?.total === 'number' ? data.total : data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);

  const selected = filteredRows.find((r) => r.id === selectedId) ?? null;

  const applySearch = () => {
    const next = qInput.trim();
    setPage(0);
    if (next === q) void load();
    else setQ(next);
  };

  const handlePreview = () => {
    if (!data) return;
    setPreviewHtml(
      buildSimpleA4TableHtml({
        title: 'Audit Log',
        subtitle: `${from || '…'} → ${to || '…'} · ${filteredRows.length} events`,
        shopName: settings?.companyName || 'Payilo POS',
        columns: [
          { key: 'createdAt', label: 'When' },
          { key: 'userName', label: 'User' },
          { key: 'action', label: 'Action' },
          { key: 'entity', label: 'Entity' },
          { key: 'summary', label: 'Summary' },
        ],
        rows: filteredRows.map((r) => ({
          createdAt: formatDate(r.createdAt, 'datetime'),
          userName: r.userName || '—',
          action: r.action,
          entity: r.entity,
          summary: r.summary || '',
        })),
      })
    );
    setPreviewOpen(true);
  };

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Audit Log"
        icon={ScrollText}
        subtitle="User actions log"
        actions={
          <>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => {
                setPage(0);
                setQ(qInput.trim());
                if (qInput.trim() === q) void load();
              }}
            >
              <RefreshCw className="h-3.5 w-3.5 mr-1" />
              Refresh
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={handlePreview} disabled={!data}>
              <Eye className="h-3.5 w-3.5 mr-1" />
              Preview
            </Button>
          </>
        }
      />

      <div className="shrink-0 rounded-md border bg-card p-3 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-2">
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">From</Label>
          <Input type="date" value={from} onChange={(e) => { setPage(0); setFrom(e.target.value); }} className="h-9" />
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">To</Label>
          <Input type="date" value={to} onChange={(e) => { setPage(0); setTo(e.target.value); }} className="h-9" />
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">Entity</Label>
          <Select
            value={entity || '__all__'}
            onValueChange={(v) => {
              setPage(0);
              setEntity(v === '__all__' ? '' : v);
            }}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All entities</SelectItem>
              {ENTITY_OPTIONS.filter(Boolean).map((e) => (
                <SelectItem key={e} value={e}>
                  {e}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">Action</Label>
          <Select
            value={action || '__all__'}
            onValueChange={(v) => {
              setPage(0);
              setAction(v === '__all__' ? '' : v);
            }}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All actions</SelectItem>
              {ACTION_OPTIONS.filter(Boolean).map((a) => (
                <SelectItem key={a} value={a}>
                  {a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">User</Label>
          <Select
            value={userFilter || '__all__'}
            onValueChange={(v) => setUserFilter(v === '__all__' ? '' : v)}
          >
            <SelectTrigger className="h-9">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__all__">All users</SelectItem>
              {userNames.map((u) => (
                <SelectItem key={u} value={u}>
                  {u}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1 col-span-2">
          <Label className="text-xs font-semibold">Search</Label>
          <Input
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') applySearch();
            }}
            placeholder="User, summary, entity id… (Enter to apply)"
            className="h-9"
          />
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] gap-2 overflow-hidden lg:grid-cols-[1.4fr_1fr]">
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground flex items-center justify-between gap-2">
            <span className="flex items-center gap-1">
              <ScrollText className="h-3.5 w-3.5" />
              Log
              {userFilter && data && filteredRows.length !== data.rows.length ? (
                <Badge variant="secondary" className="ml-1 h-5 px-1.5 text-[10px] tabular-nums">
                  filtered {filteredRows.length}
                </Badge>
              ) : null}
            </span>
            <span className="text-xs font-normal normal-case text-muted-foreground">
              {total === 0 ? (
                '0'
              ) : (
                <>
                  {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} of{' '}
                  <b className="text-foreground">{total}</b>
                </>
              )}
            </span>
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
                    <TableHead className="h-8 text-xs">When</TableHead>
                    <TableHead className="h-8 text-xs">User</TableHead>
                    <TableHead className="h-8 text-xs">Action</TableHead>
                    <TableHead className="h-8 text-xs">Entity</TableHead>
                    <TableHead className="h-8 text-xs">Summary</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!filteredRows.length ? (
                    <TableRow>
                      <TableCell colSpan={5} className="h-20 text-center text-sm text-muted-foreground">
                        No audit events for these filters.
                      </TableCell>
                    </TableRow>
                  ) : (
                    filteredRows.map((r) => (
                      <TableRow
                        key={r.id}
                        className={cn(
                          'text-sm cursor-pointer hover:bg-muted/50',
                          selectedId === r.id && 'bg-primary/10'
                        )}
                        onClick={() => setSelectedId(r.id)}
                      >
                        <TableCell className="py-1.5 text-xs whitespace-nowrap text-muted-foreground">
                          {formatDate(r.createdAt, 'datetime')}
                        </TableCell>
                        <TableCell className="py-1.5 font-medium">{r.userName || '—'}</TableCell>
                        <TableCell className="py-1.5 text-xs">{r.action}</TableCell>
                        <TableCell className="py-1.5">
                          <div className="text-xs">{r.entity}</div>
                          {r.entityId && (
                            <div className="text-[10px] font-mono text-muted-foreground truncate max-w-[100px]">
                              {r.entityId}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="py-1.5 text-xs max-w-[200px] truncate" title={r.summary || ''}>
                          {r.summary || '—'}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            )}
          </div>
          {total > 0 && (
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
          )}
        </div>

        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-md border bg-card">
          <div className="border-b bg-muted/50 px-3 py-1.5 text-xs font-bold uppercase text-muted-foreground">
            Detail
          </div>
          <div className="app-h-scroll min-h-0 flex-1 p-3">
            {!selected ? (
              <p className="text-sm text-muted-foreground text-center py-8">Select an event to view detail.</p>
            ) : (
              <div className="space-y-3 text-sm">
                <div>
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">When</p>
                  <p>{formatDate(selected.createdAt, 'datetime')}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">User</p>
                  <p>{selected.userName || '—'}</p>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <p className="text-[10px] uppercase font-bold text-muted-foreground">Action</p>
                    <p>{selected.action}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase font-bold text-muted-foreground">Entity</p>
                    <p>{selected.entity}</p>
                  </div>
                </div>
                {selected.entityId && (
                  <div>
                    <p className="text-[10px] uppercase font-bold text-muted-foreground">Entity ID</p>
                    <p className="font-mono text-xs break-all">{selected.entityId}</p>
                  </div>
                )}
                <div>
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Summary</p>
                  <p className="whitespace-pre-wrap">{selected.summary || '—'}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase font-bold text-muted-foreground">Meta</p>
                  <pre className="mt-1 rounded-md border bg-muted/40 p-2 text-[11px] font-mono overflow-x-auto whitespace-pre-wrap break-all">
                    {formatMeta(selected.meta)}
                  </pre>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <ReportPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        title="Audit Log"
        html={previewHtml}
      />
    </PageShell>
  );
}
