import { useEffect, useRef } from 'react';
import { PageShell, PageScroll } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { HotkeyBar, Hotkey } from '@/components/HotkeyBar';
import { HubTabBar } from '@/components/HubTabBar';
import { PriceListPanel } from '@/components/products/PriceListPanel';
import { LabelsPanel } from '@/components/products/LabelsPanel';
import { ProductImportPanel } from '@/components/products/ProductImportPanel';
import { SectionPanel } from '@/components/SectionPanel';
import { ProductUnitsPanel } from '@/components/products/ProductUnitsPanel';
import { ProductsField } from '@/pages/products/ProductsField';
import { useProductsMaster } from '@/pages/products/useProductsMaster';
import { isProductOutOfStock } from '@/lib/looseStock';
import type { Product } from '@/types/pos';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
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
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Save,
  Trash2,
  Eraser,
  Search,
  Loader2,
  Package,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ListOrdered,
  Tags,
  Upload,
  Smartphone,
  Plus,
} from 'lucide-react';
import { ListLoadingOverlay, ListEmptyRow, ListErrorBanner } from '@/components/list';
import { CreatableCombobox } from '@/components/CreatableCombobox';
import { AppSelect } from '@/components/AppSelect';
import { cn } from '@/lib/utils';
import { FilterChip, ItemTypeToggle, ProductTypeBadge } from './products/mobileProductsUi';

const fieldClass = 'h-8 text-sm';

/** Mobile shop item master — phones (IMEI) + accessories. */
export default function MobileProductsPage() {
  const m = useProductsMaster('mobile');
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (m.activeTab !== 'items') return;
    const onKey = (e: KeyboardEvent) => {
      if (m.confirmDelete) return;
      if (e.key === 'F2') {
        e.preventDefault();
        nameRef.current?.focus();
      }
      if (e.key === 'F8') {
        e.preventDefault();
        m.handleClear();
        setTimeout(() => nameRef.current?.focus(), 50);
      }
      if (e.key === 'F9') {
        e.preventDefault();
        if (m.savingRef.current) return;
        void m.handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [m.activeTab, m.confirmDelete, m.handleSave, m.handleClear, m.savingRef]);

  const setItemType = (phone: boolean) => {
    m.setField('trackImei', phone);
    const cat = m.form.category.trim().toLowerCase();
    if (phone && (!cat || cat === 'panels' || cat === 'covers' || cat === 'chargers' || cat === 'accessories')) {
      m.setField('category', 'Phones');
    }
    if (!phone && cat === 'phones') {
      m.setField('category', 'Panels');
    }
  };

  const tabMeta =
    m.activeTab === 'rates'
      ? { subtitle: 'Bulk update cost & retail', icon: ListOrdered }
      : m.activeTab === 'labels'
        ? { subtitle: 'Print shelf labels', icon: Tags }
        : m.activeTab === 'import'
          ? { subtitle: 'CSV · phones & accessories', icon: Upload }
          : { subtitle: 'IMEI phones · panels · covers · chargers', icon: Package };

  const tableColSpan = 5 + (m.canViewCostPrice ? 1 : 0);
  const listFrom = m.total === 0 ? 0 : m.page * 50 + 1;
  const listTo = Math.min((m.page + 1) * 50, m.total);
  const filtersOn =
    !!m.searchTerm.trim() || m.categoryFilter !== 'all' || m.typeFilter !== 'all';

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Products"
        icon={tabMeta.icon}
        subtitle={tabMeta.subtitle}
        actions={
          m.activeTab === 'items' ? (
            <>
              {(m.selectedId ? m.can('products.edit') : m.can('products.create')) && (
                <Button
                  type="button"
                  size="sm"
                  className="h-8"
                  onClick={() => void m.handleSave()}
                  disabled={m.saving}
                >
                  {m.saving ? (
                    <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5 mr-1" />
                  )}
                  {m.selectedId ? 'Update' : 'Save'}
                </Button>
              )}
              <Button type="button" variant="outline" size="sm" className="h-8" onClick={m.handleClear}>
                <Eraser className="h-3.5 w-3.5 mr-1" />
                {m.selectedId ? 'New' : 'Clear'}
              </Button>
              {m.can('products.delete') && m.selectedId && (
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="h-8"
                  onClick={() => m.setConfirmDelete(true)}
                >
                  <Trash2 className="h-3.5 w-3.5 mr-1" />
                  Delete
                </Button>
              )}
            </>
          ) : null
        }
      />

      {(m.showMaster || m.showRates || m.showLabels || m.showImport) && (
        <HubTabBar
          tabs={[
            ...(m.showMaster
              ? [{ id: 'items', label: 'Master', icon: Package, hint: 'Phones & accessories' }]
              : []),
            ...(m.showImport
              ? [{ id: 'import', label: 'Import', icon: Upload, hint: 'CSV bulk import' }]
              : []),
            ...(m.showRates
              ? [{ id: 'rates', label: 'Price List', icon: ListOrdered, hint: 'Bulk prices' }]
              : []),
            ...(m.showLabels
              ? [{ id: 'labels', label: 'Labels', icon: Tags, hint: 'Shelf labels' }]
              : []),
          ]}
          value={m.activeTab}
          onChange={(id) => m.setTab(id as 'items' | 'rates' | 'labels' | 'import')}
        />
      )}

      {m.activeTab === 'rates' ? (
        <div className="min-h-0 flex-1 flex flex-col overflow-hidden">
          <PriceListPanel />
        </div>
      ) : m.activeTab === 'labels' ? (
        <div className="min-h-0 flex-1 flex flex-col overflow-hidden">
          <LabelsPanel />
        </div>
      ) : m.activeTab === 'import' ? (
        <div className="min-h-0 flex-1 flex flex-col overflow-hidden">
          <ProductImportPanel />
        </div>
      ) : (
        <PageScroll className="flex flex-col gap-2">
          <SectionPanel
            tone={m.selectedId ? 'edit' : 'inbound'}
            title={
              m.selectedId ? (
                <span className="flex items-center gap-2 min-w-0">
                  <span className="truncate">{m.selected?.name || 'Edit item'}</span>
                  {m.selected?.sku && (
                    <span className="font-mono text-[10px] text-muted-foreground font-normal shrink-0">
                      {m.selected.sku}
                    </span>
                  )}
                </span>
              ) : (
                <span className="flex items-center gap-1.5">
                  <Plus className="h-3.5 w-3.5 shrink-0 opacity-70" />
                  New item
                </span>
              )
            }
            icon={m.form.trackImei ? Smartphone : Package}
            className="shadow-sm"
            headerRight={<ItemTypeToggle value={m.form.trackImei} onChange={setItemType} />}
            bodyClassName="p-2.5"
          >
            <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-x-2.5 gap-y-1.5">
              <ProductsField label="Item name *" className="col-span-2">
                <Input
                  ref={nameRef}
                  value={m.form.name}
                  onChange={(e) => m.setField('name', e.target.value)}
                  placeholder={
                    m.form.trackImei ? 'Samsung A15 8/128 Black' : 'A15 LCD Panel / Cover'
                  }
                  className={fieldClass}
                />
              </ProductsField>

              <ProductsField label="Code *">
                <Input
                  value={m.form.sku}
                  onChange={(e) => m.setField('sku', e.target.value.toUpperCase())}
                  placeholder="SAM-A15"
                  className={cn(fieldClass, 'font-mono uppercase text-xs')}
                />
              </ProductsField>

              <ProductsField label="Barcode">
                <Input
                  value={m.form.barcode}
                  onChange={(e) => m.setField('barcode', e.target.value)}
                  placeholder="Scan…"
                  className={cn(fieldClass, 'font-mono text-xs')}
                />
              </ProductsField>

              <ProductsField label="Brand">
                <CreatableCombobox
                  value={m.form.company}
                  onChange={(v) => m.setField('company', v)}
                  options={m.companies}
                  placeholder="Samsung…"
                  clearOptionLabel="No brand"
                  emptyHint="Type brand · Create"
                />
              </ProductsField>

              <ProductsField label="Category">
                <CreatableCombobox
                  value={m.form.category}
                  onChange={(v) => m.setField('category', v)}
                  options={m.categoryChoices}
                  placeholder={m.form.trackImei ? 'Phones' : 'Panels…'}
                  clearOptionLabel="No category"
                  emptyHint="Type category · Add"
                />
              </ProductsField>

              <ProductsField
                label="Model key"
                tip={
                  m.form.trackImei
                    ? 'Id for this phone model (accessories match on this)'
                    : 'Optional short id'
                }
              >
                <Input
                  value={m.form.modelKey}
                  onChange={(e) => m.setField('modelKey', e.target.value)}
                  placeholder="samsung-a15"
                  className={cn(fieldClass, 'font-mono text-xs')}
                />
              </ProductsField>

              {!m.form.trackImei ? (
                <ProductsField
                  label="Fits models"
                  tip="Which phones this accessory fits"
                  className="col-span-2"
                >
                  <Input
                    value={m.form.compatibleModels}
                    onChange={(e) => m.setField('compatibleModels', e.target.value)}
                    placeholder="samsung-a15, redmi-13"
                    className={cn(fieldClass, 'font-mono text-xs')}
                  />
                </ProductsField>
              ) : (
                <ProductsField label="IMEI stock" tip="Handsets registered below">
                  <Input
                    value={String(m.selectedProduct?.stock ?? m.form.stock ?? 0)}
                    className={cn(fieldClass, 'tabular-nums font-semibold')}
                    disabled
                    readOnly
                  />
                </ProductsField>
              )}

              {m.canViewCostPrice && (
                <ProductsField label={`Cost (${m.currency})`}>
                  <Input
                    type="number"
                    step="0.01"
                    min="0"
                    value={m.form.costPrice}
                    onChange={(e) => m.setField('costPrice', e.target.value)}
                    placeholder="0"
                    className={cn(fieldClass, 'tabular-nums')}
                  />
                </ProductsField>
              )}

              <ProductsField
                label={`Retail (${m.currency})`}
                trailing={
                  m.canViewCostPrice && m.retail > 0 ? (
                    <span
                      className={cn(
                        'text-[10px] font-bold tabular-nums',
                        m.gp >= 0 ? 'text-emerald-600' : 'text-destructive'
                      )}
                    >
                      {m.gp.toFixed(0)}%
                    </span>
                  ) : null
                }
              >
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={m.form.sellingPrice}
                  onChange={(e) => m.setField('sellingPrice', e.target.value)}
                  placeholder="0"
                  className={cn(fieldClass, 'tabular-nums')}
                />
              </ProductsField>

              {!m.form.trackImei && (
                <ProductsField label="Qty">
                  <Input
                    type="number"
                    min="0"
                    value={m.form.stock}
                    onChange={(e) => m.setField('stock', e.target.value)}
                    className={cn(fieldClass, 'tabular-nums')}
                  />
                </ProductsField>
              )}

              <ProductsField label="Reorder" tip={`Low stock alert (default ${m.defaultReorderLevel})`}>
                <Input
                  type="number"
                  min="0"
                  max={500}
                  value={m.form.reorderLevel}
                  onChange={(e) => m.setField('reorderLevel', e.target.value)}
                  className={cn(fieldClass, 'tabular-nums')}
                />
              </ProductsField>

              <ProductsField label="Location">
                <Input
                  value={m.form.location}
                  onChange={(e) => m.setField('location', e.target.value)}
                  placeholder="Display A1"
                  className={fieldClass}
                  maxLength={40}
                />
              </ProductsField>

              <ProductsField label="Remarks" className="col-span-2">
                <Input
                  value={m.form.description}
                  onChange={(e) => m.setField('description', e.target.value)}
                  placeholder="Color, box, condition…"
                  className={fieldClass}
                />
              </ProductsField>
            </div>

            {m.form.trackImei && m.selectedId && (
              <div className="mt-2">
                <ProductUnitsPanel
                  productId={m.selectedId}
                  formatMoney={m.formatMoney}
                  canEdit={m.can('products.edit')}
                  onStockChange={() => void m.refreshSelected()}
                />
              </div>
            )}
            {m.form.trackImei && !m.selectedId && (
              <p className="mt-2 text-[11px] text-muted-foreground rounded-md border border-dashed px-2.5 py-1.5 bg-muted/15">
                Save this phone first — then scan IMEIs here.
              </p>
            )}
          </SectionPanel>

          {/* Search + filters — one compact bar */}
          <div className="rounded-md border bg-card px-2 py-1.5 flex flex-col gap-1.5 sm:flex-row sm:items-center shrink-0">
            <div className="relative flex-1 min-w-0">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={m.searchTerm}
                onChange={(e) => {
                  m.setSearchTerm(e.target.value);
                  m.setPage(0);
                }}
                placeholder="Search name, code, brand, IMEI…"
                className="h-8 pl-7 text-sm"
              />
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <FilterChip
                active={m.typeFilter === 'all'}
                label="All"
                onClick={() => {
                  m.setTypeFilter('all');
                  m.setPage(0);
                }}
              />
              <FilterChip
                active={m.typeFilter === 'phone'}
                label="Phones"
                onClick={() => {
                  m.setTypeFilter('phone');
                  m.setPage(0);
                }}
              />
              <FilterChip
                active={m.typeFilter === 'accessory'}
                label="Parts"
                onClick={() => {
                  m.setTypeFilter('accessory');
                  m.setPage(0);
                }}
              />
            </div>
            <AppSelect
              className="h-8 w-full min-w-0 shrink-0 sm:w-[140px]"
              variant="filter"
              value={m.categoryFilter}
              onChange={(value) => {
                m.setCategoryFilter(value);
                m.setPage(0);
              }}
              options={m.categoryFilterOptions}
              placeholder="Category"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 w-8 p-0 shrink-0"
              onClick={m.refreshList}
              disabled={m.listLoading}
              title="Refresh"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', m.listLoading && 'animate-spin')} />
            </Button>
          </div>

          {m.listError && <ListErrorBanner message={m.listError} onRetry={m.refreshList} />}

          <div className="flex flex-col rounded-md border overflow-hidden bg-card relative shadow-sm">
            <div className="shrink-0 flex items-center justify-between gap-2 border-b bg-muted/40 px-2.5 py-1">
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {m.listLoading && m.total === 0
                  ? 'Loading…'
                  : m.total === 0
                    ? filtersOn
                      ? 'No matches'
                      : 'No items yet'
                    : `${listFrom}–${listTo} of ${m.total}`}
              </span>
              {m.selectedId ? (
                <button
                  type="button"
                  className="text-[11px] font-medium text-primary hover:underline"
                  onClick={m.handleClear}
                >
                  + New
                </button>
              ) : null}
            </div>

            {m.listLoading && <ListLoadingOverlay />}

            <div className="overflow-x-auto">
              <Table className="min-w-[520px]">
                <TableHeader>
                  <TableRow className="bg-muted/50 hover:bg-muted/50 border-b">
                    <TableHead className="h-7 text-[10px] font-bold uppercase tracking-wide w-[88px]">
                      Code
                    </TableHead>
                    <TableHead className="h-7 text-[10px] font-bold uppercase tracking-wide">
                      Item
                    </TableHead>
                    <TableHead className="h-7 text-[10px] font-bold uppercase tracking-wide text-right w-[52px]">
                      Stock
                    </TableHead>
                    {m.canViewCostPrice && (
                      <TableHead className="h-7 text-[10px] font-bold uppercase tracking-wide text-right hidden sm:table-cell w-[72px]">
                        Cost
                      </TableHead>
                    )}
                    <TableHead className="h-7 text-[10px] font-bold uppercase tracking-wide text-right w-[80px]">
                      Retail
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {m.pageItems.length === 0 && !m.listLoading ? (
                    <ListEmptyRow
                      colSpan={tableColSpan}
                      message={
                        m.listError
                          ? 'Could not load items.'
                          : filtersOn
                            ? 'No items match your filters.'
                            : 'Add a phone or accessory above.'
                      }
                    />
                  ) : (
                    m.pageItems.map((product: Product) => {
                      const low = m.isLowStockItem(product);
                      const out = isProductOutOfStock(product);
                      const selected = m.selectedId === product.id;
                      return (
                        <TableRow
                          key={product.id}
                          onClick={() => void m.loadItem(product)}
                          className={cn(
                            'cursor-pointer border-l-2 border-l-transparent',
                            selected && 'bg-primary/10 hover:bg-primary/15 border-l-primary',
                            !selected && out && 'bg-destructive/[0.04]',
                            !selected && !out && low && 'bg-amber-500/[0.04]'
                          )}
                        >
                          <TableCell className="py-1.5 font-mono text-[11px] text-muted-foreground align-middle">
                            {product.sku}
                          </TableCell>
                          <TableCell className="py-1.5 align-middle">
                            <div className="flex items-start gap-1.5 min-w-0">
                              <div className="min-w-0 flex-1">
                                <p className="text-sm font-medium leading-tight truncate">
                                  {product.name}
                                </p>
                                <p className="text-[10px] text-muted-foreground truncate mt-0.5">
                                  {[product.company || null, product.category || null, product.modelKey || null]
                                    .filter(Boolean)
                                    .join(' · ') || '—'}
                                </p>
                              </div>
                              <div className="flex flex-col items-end gap-0.5 shrink-0 pt-0.5">
                                <ProductTypeBadge phone={!!product.trackImei} />
                                {out ? (
                                  <Badge variant="destructive" className="text-[9px] px-1 py-0 h-3.5">
                                    Out
                                  </Badge>
                                ) : low ? (
                                  <Badge
                                    variant="outline"
                                    className="text-[9px] px-1 py-0 h-3.5 border-amber-500 text-amber-700"
                                  >
                                    Low
                                  </Badge>
                                ) : null}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell
                            className={cn(
                              'py-1.5 text-right tabular-nums text-sm font-bold align-middle',
                              (low || out) && 'text-destructive'
                            )}
                          >
                            {product.stock ?? 0}
                          </TableCell>
                          {m.canViewCostPrice && (
                            <TableCell className="py-1.5 text-right tabular-nums text-xs text-muted-foreground hidden sm:table-cell align-middle">
                              {m.formatMoney(product.costPrice)}
                            </TableCell>
                          )}
                          <TableCell className="py-1.5 text-right tabular-nums text-sm font-semibold align-middle">
                            {m.formatMoney(product.sellingPrice)}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </div>

            {m.total > 0 && (
              <div className="shrink-0 flex items-center justify-between gap-2 border-t bg-muted/30 px-2 py-1">
                <span className="text-[11px] text-muted-foreground">
                  Page {m.page + 1}/{m.totalPages}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2"
                    disabled={m.listLoading || m.page <= 0}
                    onClick={() => m.setPage((p) => Math.max(0, p - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2"
                    disabled={m.listLoading || m.page >= m.totalPages - 1}
                    onClick={() => m.setPage((p) => p + 1)}
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </div>

          <HotkeyBar hint="Products" spacerClassName="h-9">
            <Hotkey keys="F2" label="Name" />
            <Hotkey keys="F8" label="Clear" />
            <Hotkey keys="F9" label="Save" />
            <Hotkey keys="Click" label="Edit" />
          </HotkeyBar>
        </PageScroll>
      )}

      <AlertDialog open={m.confirmDelete} onOpenChange={m.setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete item?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <span className="font-medium text-foreground">{m.selected?.name}</span> (
              {m.selected?.sku})? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void m.handleDelete()}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}
