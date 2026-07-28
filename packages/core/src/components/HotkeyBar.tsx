import { cn } from '@/lib/utils';

type Props = {
  children: React.ReactNode;
  className?: string;
  /** Trailing hint on the right (desktop) */
  hint?: React.ReactNode;
  /** Right-side actions before hint (e.g. shortcuts help) */
  actions?: React.ReactNode;
  /** Override in-flow spacer height (default h-8) */
  spacerClassName?: string;
};

/**
 * Function-key strip fixed flush to the bottom of the window
 * (offset for desktop sidebar). Includes an in-flow spacer so page
 * content is not hidden underneath.
 */
export function HotkeyBar({ children, className, hint, actions, spacerClassName }: Props) {
  return (
    <>
      {/* In-flow spacer: h-7 + -mt-2 cancels typical page gap-2 above the fixed strip */}
      <div className={cn('mt-auto shrink-0 h-7 -mt-2', spacerClassName)} aria-hidden />
      <div
        className={cn(
          'fixed bottom-0 left-0 right-0 z-40 md:left-[var(--app-sidebar-w,220px)]',
          'border-t border-slate-800 bg-slate-900 text-slate-100',
          'px-2.5 py-1 text-[11px] font-medium',
          'pb-[max(0.25rem,env(safe-area-inset-bottom))]',
          className
        )}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {children}
          {actions ? <span className="ml-auto flex shrink-0 items-center gap-1">{actions}</span> : null}
          {hint && !actions ? (
            <span className="ml-auto hidden shrink-0 text-slate-400 sm:inline">{hint}</span>
          ) : null}
          {hint && actions ? (
            <span className="hidden shrink-0 text-slate-400 lg:inline">{hint}</span>
          ) : null}
        </div>
      </div>
    </>
  );
}

export function Hotkey({ keys, label }: { keys: string; label: string }) {
  return (
    <span>
      <b className="text-amber-300">{keys}</b> {label}
    </span>
  );
}
