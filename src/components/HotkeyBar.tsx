import { cn } from '@/lib/utils';

type Props = {
  children: React.ReactNode;
  className?: string;
  /** Trailing hint on the right (desktop) */
  hint?: React.ReactNode;
};

/**
 * Function-key strip fixed flush to the bottom of the window
 * (offset for desktop sidebar). Includes an in-flow spacer so page
 * content is not hidden underneath.
 */
export function HotkeyBar({ children, className, hint }: Props) {
  return (
    <>
      {/* In-flow spacer matching bar height */}
      <div className="mt-auto shrink-0 h-9" aria-hidden />
      <div
        className={cn(
          'fixed bottom-0 left-0 right-0 z-40 md:left-[var(--app-sidebar-w,220px)]',
          'border-t border-slate-800 bg-slate-900 text-slate-100',
          'px-2.5 py-1.5 text-[11px] font-medium',
          className
        )}
      >
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {children}
          {hint ? (
            <span className="ml-auto text-slate-400 hidden sm:inline">{hint}</span>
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
