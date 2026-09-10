import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { Input } from '@/components/ui/input';
import { reportFilterSearchInputClass } from '@/components/ReportStudioAsideLayout';
import { Search, X } from 'lucide-react';
import type { Product } from '@/types/pos';
import { cn } from '@/lib/utils';

export type ReportItemPick = { id: string; name: string; sku?: string };

type Props = {
  value: ReportItemPick | null;
  onChange: (next: ReportItemPick | null) => void;
  /** Products sold in the current period — preferred matches before API search. */
  periodOptions?: ReportItemPick[];
};

export function ReportItemProductFilter({ value, onChange, periodOptions = [] }: Props) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<ReportItemPick[]>([]);
  const [loading, setLoading] = useState(false);
  const reqRef = useRef(0);

  useEffect(() => {
    if (value) setQuery(value.name);
  }, [value?.id, value?.name]);

  useEffect(() => {
    if (value) {
      setMatches([]);
      setLoading(false);
      return;
    }
    const term = query.trim().toLowerCase();
    if (!term) {
      setMatches([]);
      setLoading(false);
      return;
    }

    const local = periodOptions
      .filter(
        (p) =>
          p.name.toLowerCase().includes(term) ||
          (p.sku || '').toLowerCase().includes(term)
      )
      .slice(0, 12);
    if (local.length) {
      setMatches(local);
      setLoading(false);
    }

    const req = ++reqRef.current;
    setLoading(!local.length);
    const handle = window.setTimeout(async () => {
      try {
        const page = await api.getProductsPage({ q: term, limit: 12 });
        if (req !== reqRef.current) return;
        const apiItems = (Array.isArray(page.items) ? (page.items as Product[]) : []).map((p) => ({
          id: p.id,
          name: p.name,
          sku: p.sku,
        }));
        const byId = new Map<string, ReportItemPick>();
        for (const p of [...local, ...apiItems]) byId.set(p.id, p);
        setMatches(Array.from(byId.values()).slice(0, 12));
      } catch {
        if (req === reqRef.current && !local.length) setMatches([]);
      } finally {
        if (req === reqRef.current) setLoading(false);
      }
    }, 220);
    return () => window.clearTimeout(handle);
  }, [query, value, periodOptions]);

  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        id="itemHistoryProduct"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          if (value) onChange(null);
        }}
        placeholder="Item name or SKU…"
        className={cn(reportFilterSearchInputClass, 'pl-8 pr-8')}
        autoComplete="off"
      />
      {(value || query) && (
        <button
          type="button"
          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
          onClick={() => {
            onChange(null);
            setQuery('');
            setMatches([]);
          }}
          title="Clear item"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
      {!value && query.trim() && (matches.length > 0 || loading) && (
        <ul className="absolute z-30 mt-1 max-h-52 w-full overflow-auto rounded-md border bg-popover py-1 shadow-md">
          {loading && matches.length === 0 ? (
            <li className="px-2.5 py-1.5 text-xs text-muted-foreground">Searching…</li>
          ) : (
            matches.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="flex w-full flex-col gap-0.5 px-2.5 py-1.5 text-left hover:bg-muted"
                  onClick={() => onChange(p)}
                >
                  <span className="truncate text-xs font-medium">{p.name}</span>
                  {p.sku ? (
                    <span className="truncate text-[10px] text-muted-foreground">{p.sku}</span>
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
