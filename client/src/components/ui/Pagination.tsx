import { ChevronLeft, ChevronRight } from 'lucide-react';

export type PaginationMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext?: boolean;
  hasPrev?: boolean;
};

type Props = {
  meta: PaginationMeta;
  onPageChange: (page: number) => void;
  /** Compact label for nested panels */
  compact?: boolean;
};

export function Pagination({ meta, onPageChange, compact }: Props) {
  const { page, totalPages, total, limit } = meta;
  if (total <= 0) return null;

  const from = (page - 1) * limit + 1;
  const to = Math.min(page * limit, total);

  return (
    <div
      className={`flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between ${
        compact ? 'pt-3' : 'border-t border-slate-100 px-1 pt-4'
      }`}
    >
      <p className="text-xs text-slate-500 sm:text-sm">
        Showing <span className="font-medium text-slate-700">{from}</span>–
        <span className="font-medium text-slate-700">{to}</span> of{' '}
        <span className="font-medium text-slate-700">{total}</span>
      </p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className="btn-secondary btn-sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" />
          {!compact && <span>Prev</span>}
        </button>
        <span className="min-w-[4.5rem] text-center text-sm text-slate-600">
          {page} / {totalPages}
        </span>
        <button
          type="button"
          className="btn-secondary btn-sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Next page"
        >
          {!compact && <span>Next</span>}
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export const emptyPage = <T,>(limit = 25): { items: T[] } & PaginationMeta => ({
  items: [],
  page: 1,
  limit,
  total: 0,
  totalPages: 1,
  hasNext: false,
  hasPrev: false,
});
