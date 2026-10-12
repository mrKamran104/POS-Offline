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
import { ReportPeriodSelect } from '@/components/ReportPeriodSelect';
import { useReportPeriodRange } from '@/hooks/useReportPeriodRange';
import { PageTitleBar } from '@/components/PageTitleBar';
import { ListEmptyRow, ListLoadingOverlay } from '@/components/list';
import { useShopLocale } from '@/hooks/useShopLocale';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { type PrintPageOrientation } from '@/lib/print';
import { ReportPreviewDialog } from '@/components/ReportPreviewDialog';
import { cn } from '@/lib/utils';
import { getReceiptPromoLine } from '@/lib/branding';
import {
  reportSnColMeta,
  reportDateTimeColMeta,
  formatReportPeriod,
  formatReportDateTime,
  reportAppliedFiltersLine,
  reportShopChrome,
} from '@/lib/reportColumns';
import { type JsreportTablePayload } from '@/lib/reportJsreport';
import { useJsreportHtml } from '@/hooks/useJsreportHtml';
import {
  auditActionLabel,
  auditEntityLabel,
  extractChanges,
  extractFacts,
  extractItemRows,
  formatAuditValue,
  humanizeKey,
  itemRowLabel,
} from '@/lib/auditDetail';
import { fetchAllPages } from '@/lib/fetchAllPages';

const PAGE_SIZE = 100;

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
  users?: string[];
  limit?: number;
  offset?: number;
};

const ENTITY_OPTIONS = [
  'invoice',
  'return',
  'purchase',
  'purchase_return',
  'purchase_order',
  'product',
  'customer',
  'supplier',
  'expense',
  'stock_adjustment',
  'stock_adjustment_bulk',
  'credit_payment',
  'supplier_payment',
  'quotation',
  'day_close',
  'price_list',
  'invoice_settings',
  'about_settings',
  'user',
  'session',
  'auth',
];

const ACTION_OPTIONS = [
  'create',
  'update',
  'delete',
  'login',
  'override',
  'import',
  'auth.confirm_cashier',
  'auth.confirm_cashier_fail',
  'auth.manager_pin_lock',
  'auth.manager_pin_fail',
];

function DetailSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-[10px] uppercase font-bold text-muted-foreground">{title}</p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

function KvTable({
  rows,
}: {
  rows: { key: string; label: string; value: string }[];
}) {
  if (!rows.length) return null;
  return (
    <div className="overflow-hidden rounded-md border">
      <table className="w-full text-xs">
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-t align-top first:border-t-0">
              <td className="w-[40%] px-2 py-1.5 font-medium whitespace-nowrap text-muted-foreground">
                {row.label}
              </td>
              <td className="px-2 py-1.5 font-medium break-all">{row.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function AuditReport() {
  const { formatDate, timezone, shopType } = useShopLocale();
  const { settings, logoUrl } = usePrintAssets();
  const { toast } = useToast();
  const period = useReportPeriodRange({ defaultPreset: 'week' });
  const { from, to } = period;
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
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewOrientation, setPreviewOrientation] = useState<PrintPageOrientation>('portrait');
  const [previewBuild, setPreviewBuild] = useState<{
    rows: AuditRow[];
    total: number;
  } | null>(null);

  const previewPayload = useMemo((): JsreportTablePayload | null => {
    if (!previewBuild) return null;
    const chrome = reportShopChrome(settings, shopType, logoUrl);
    return {
      title: 'Audit Log',
      shopName: chrome.shopName,
      shopAddress: chrome.shopAddress,
      shopPhone: chrome.shopPhone,
      shopEmail: chrome.shopEmail,
      logoUrl: chrome.logoUrl,
      printedAt: chrome.printedAt,
      period: formatReportPeriod(from, to),
      promo: getReceiptPromoLine(shopType, 'report'),
      timezone,
      filters: reportAppliedFiltersLine([
        { label: 'Entity', on: entity ? auditEntityLabel(entity) : '' },
        { label: 'Action', on: action ? auditActionLabel(action) : '' },
        { label: 'User', on: userFilter },
        { label: 'Search', on: q },
      ]),
      kpis: [
        {
          label: 'Events',
          value:
            previewBuild.total > previewBuild.rows.length
              ? `${previewBuild.rows.length} of ${previewBuild.total}`
              : String(previewBuild.rows.length),
        },
      ],
      columns: [
        reportSnColMeta(),
        { key: 'userName', label: 'User' },
        { key: 'action', label: 'Action' },
        { key: 'entity', label: 'Entity' },
        reportDateTimeColMeta(),
        { key: 'summary', label: 'Summary' },
      ],
      rows: previewBuild.rows.map((r, i) => ({
        sn: i + 1,
        dateTime: formatReportDateTime(r.createdAt),
        userName: r.userName || '—',
        action: auditActionLabel(r.action),
        entity: auditEntityLabel(r.entity),
        summary: r.summary || '',
      })),
    };
  }, [
    previewBuild,
    settings,
    logoUrl,
    shopType,
    from,
    to,
    timezone,
    entity,
    action,
    userFilter,
    q,
  ]);

  const { html: previewHtml, loading: previewRenderLoading } = useJsreportHtml(
    previewOpen ? previewPayload : null,
    previewOrientation
  );

  // Guards against a stale (superseded) request overwriting fresher data when the
  // user changes filters again before the first response arrives.
  const requestIdRef = useRef(0);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    try {
      const result = (await api.getAuditReport({
        from: from || undefined,
        to: to || undefined,
        entity: entity || undefined,
        action: action || undefined,
        userName: userFilter || undefined,
        q: q.trim() || undefined,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
        tz: timezone,
      })) as AuditData;
      if (requestIdRef.current !== requestId) return;
      const rows = result.rows || [];
      setData(result);
      setSelectedId((prev) =>
        prev && rows.some((r) => r.id === prev) ? prev : rows[0]?.id ?? null
      );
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
  }, [from, to, entity, action, userFilter, q, page, timezone, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const next = qInput.trim();
    if (next === q) return;
    const delay = next ? 250 : 0;
    const handle = window.setTimeout(() => {
      setPage(0);
      setQ(next);
    }, delay);
    return () => window.clearTimeout(handle);
  }, [qInput, q]);

  const rows = data?.rows || [];
  const userNames = useMemo(() => {
    const set = new Set<string>(data?.users || []);
    if (!data?.users?.length) {
      for (const r of data?.rows || []) {
        const n = (r.userName || '').trim();
        if (n) set.add(n);
      }
    }
    if (userFilter) set.add(userFilter);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data, userFilter]);

  const total = typeof data?.total === 'number' ? data.total : data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE) || 1);

  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const selectedChanges = useMemo(() => extractChanges(selected?.meta), [selected?.meta]);
  const selectedFacts = useMemo(() => extractFacts(selected?.meta), [selected?.meta]);
  const selectedItems = useMemo(() => extractItemRows(selected?.meta), [selected?.meta]);

  const applySearch = () => {
    const next = qInput.trim();
    setPage(0);
    if (next === q) void load();
    else setQ(next);
  };

  const handlePreview = async () => {
    if (!data) return;
    setPreviewLoading(true);
    try {
      const { items: previewRows, total: previewTotal } = await fetchAllPages<AuditRow>({
        pageSize: 500,
        fetchPage: async (offset, limit) => {
          const result = (await api.getAuditReport({
            from: from || undefined,
            to: to || undefined,
            entity: entity || undefined,
            action: action || undefined,
            userName: userFilter || undefined,
            q: q.trim() || undefined,
            limit,
            offset,
            tz: timezone,
          })) as AuditData;
          return {
            items: result.rows || [],
            total: typeof result.total === 'number' ? result.total : result.rows?.length || 0,
          };
        },
      });

      if (!previewRows.length) {
        toast({
          title: 'Nothing to preview',
          description: 'No audit events match the current filters.',
          variant: 'destructive',
        });
        return;
      }

      setPreviewOrientation('portrait');
      setPreviewBuild({ rows: previewRows, total: previewTotal });
      setPreviewOpen(true);
    } catch (error: unknown) {
      toast({
        title: 'Preview failed',
        description: getErrorMessage(error),
        variant: 'destructive',
      });
    } finally {
      setPreviewLoading(false);
    }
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
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8"
              onClick={() => void handlePreview()}
              disabled={!data || previewLoading || total === 0}
            >
              {previewLoading ? (
                <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
              ) : (
                <Eye className="h-3.5 w-3.5 mr-1" />
              )}
              Preview
            </Button>
          </>
        }
      />

      <div className="shrink-0 rounded-md border bg-card p-2 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-1.5">
        <div className="col-span-2">
          <ReportPeriodSelect
            idPrefix="audit"
            size="md"
            preset={period.preset}
            onPresetChange={(v) => {
              setPage(0);
              period.setPreset(v);
            }}
            customStart={period.customStart}
            customEnd={period.customEnd}
            onCustomStartChange={(v) => {
              setPage(0);
              period.setCustomStart(v);
            }}
            onCustomEndChange={(v) => {
              setPage(0);
              period.setCustomEnd(v);
            }}
          />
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
              {ENTITY_OPTIONS.map((e) => (
                <SelectItem key={e} value={e}>
                  {auditEntityLabel(e)}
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
              {ACTION_OPTIONS.map((a) => (
                <SelectItem key={a} value={a}>
                  {auditActionLabel(a)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1">
          <Label className="text-xs font-semibold">User</Label>
          <Select
            value={userFilter || '__all__'}
            onValueChange={(v) => {
              setPage(0);
              setUserFilter(v === '__all__' ? '' : v);
            }}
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
            placeholder="User, summary, entity id…"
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
          <div className="app-h-scroll relative min-h-0 flex-1">
            {loading && <ListLoadingOverlay />}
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
                {!rows.length && !loading ? (
                  <ListEmptyRow colSpan={5} message="No audit events for these filters." />
                ) : (
                  rows.map((r) => (
                    <TableRow
                      key={r.id}
                      className={cn(
                        'text-sm cursor-pointer hover:bg-muted/50',
                        selectedId === r.id && 'bg-primary/10'
                      )}
                      onClick={() => setSelectedId(r.id)}
                    >
                      <TableCell className="py-1.5 text-xs whitespace-nowrap text-muted-foreground">
                        {formatDate(r.createdAt, 'datetimeSeconds')}
                      </TableCell>
                      <TableCell className="py-1.5 font-medium">{r.userName || '—'}</TableCell>
                      <TableCell className="py-1.5 text-xs">{auditActionLabel(r.action)}</TableCell>
                      <TableCell className="py-1.5">
                        <div className="text-xs">{auditEntityLabel(r.entity)}</div>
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
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <p className="text-[10px] uppercase font-bold text-muted-foreground">When</p>
                    <p>{formatDate(selected.createdAt, 'datetimeSeconds')}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase font-bold text-muted-foreground">User</p>
                    <p>{selected.userName || '—'}</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge variant="secondary" className="text-[10px] uppercase">
                    {auditActionLabel(selected.action)}
                  </Badge>
                  <Badge variant="outline" className="text-[10px] uppercase">
                    {auditEntityLabel(selected.entity)}
                  </Badge>
                </div>
                <DetailSection title="Summary">
                  <p className="whitespace-pre-wrap leading-snug">{selected.summary || '—'}</p>
                </DetailSection>

                {selectedFacts.length > 0 && (
                  <DetailSection title="Details">
                    <KvTable rows={selectedFacts} />
                  </DetailSection>
                )}

                {selectedChanges.length > 0 && (
                  <DetailSection title="Changes">
                    <div className="overflow-hidden rounded-md border">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/50 text-[10px] uppercase text-muted-foreground">
                          <tr>
                            <th className="px-2 py-1.5 text-left font-bold">Field</th>
                            <th className="px-2 py-1.5 text-left font-bold">From</th>
                            <th className="px-2 py-1.5 text-left font-bold">To</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedChanges.map((c, i) => (
                            <tr key={`${c.field}-${i}`} className="border-t align-top">
                              <td className="px-2 py-1.5 font-medium whitespace-nowrap">
                                {humanizeKey(c.field)}
                              </td>
                              <td className="px-2 py-1.5 text-muted-foreground break-all">
                                {formatAuditValue(c.field, c.from)}
                              </td>
                              <td className="px-2 py-1.5 font-medium break-all">
                                {formatAuditValue(c.field, c.to)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </DetailSection>
                )}

                {selectedItems.length > 0 && (
                  <DetailSection title={`Items (${selectedItems.length})`}>
                    <div className="overflow-hidden rounded-md border">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/50 text-[10px] uppercase text-muted-foreground">
                          <tr>
                            <th className="px-2 py-1.5 text-left font-bold">Item</th>
                            <th className="px-2 py-1.5 text-right font-bold">Qty</th>
                            <th className="px-2 py-1.5 text-right font-bold">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedItems.map((item, i) => (
                            <tr key={i} className="border-t align-top">
                              <td className="px-2 py-1.5 font-medium break-all">
                                {itemRowLabel(item)}
                                {item.batchNo ? (
                                  <span className="block text-[10px] text-muted-foreground">
                                    Batch {String(item.batchNo)}
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums">
                                {formatAuditValue('quantity', item.quantity ?? item.qty)}
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums">
                                {formatAuditValue(
                                  'total',
                                  item.total ?? item.sellingPrice ?? item.amount
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </DetailSection>
                )}

                {selectedFacts.length === 0 &&
                  selectedChanges.length === 0 &&
                  selectedItems.length === 0 && (
                    <DetailSection title="Details">
                      <p className="text-muted-foreground text-xs">
                        No stored snapshot for this event. New actions after app restart will include
                        full details here.
                      </p>
                    </DetailSection>
                  )}

                {selected.entityId && (
                  <p className="text-[10px] text-muted-foreground break-all pt-1">
                    Ref: {selected.entityId}
                  </p>
                )}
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
        orientation={previewOrientation}
        onOrientationChange={setPreviewOrientation}
        loading={previewRenderLoading}
      />
    </PageShell>
  );
}
