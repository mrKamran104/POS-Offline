import { Children, isValidElement, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { PageTitleBar } from '@/components/PageTitleBar';

interface PageShellProps {
  children: React.ReactNode;
  className?: string;
  /** Dense pages: body clips; inner panels scroll (POS / masters). */
  fillViewport?: boolean;
}

function isPageTitleBar(node: ReactNode): boolean {
  return isValidElement(node) && node.type === PageTitleBar;
}

/** Pull gap / space-y from shell className so the scroll body keeps the same rhythm. */
function bodySpacingClass(className?: string): string {
  if (!className) return 'gap-2';
  const spaceY = className.match(/\bspace-y-\S+/)?.[0];
  if (spaceY) return spaceY;
  const gap = className.match(/\bgap-\S+/)?.[0];
  if (gap) return gap;
  return 'gap-2';
}

/**
 * App page wrapper inside Layout main column.
 * Keeps PageTitleBar fixed; everything after it scrolls (or fills for fillViewport).
 */
export function PageShell({ children, className, fillViewport }: PageShellProps) {
  const items = Children.toArray(children);
  const titleIndex = items.findIndex(isPageTitleBar);
  const spacing = bodySpacingClass(className);

  const shellClass = cn(
    'relative flex h-full min-h-0 flex-1 flex-col overflow-hidden p-4',
    className
  );

  if (titleIndex === -1) {
    return (
      <div className={shellClass}>
        {fillViewport ? (
          children
        ) : (
          <div className={cn('min-h-0 flex-1 overflow-y-auto flex flex-col', spacing)}>
            {children}
          </div>
        )}
      </div>
    );
  }

  const before = items.slice(0, titleIndex);
  const title = items[titleIndex];
  const after = items.slice(titleIndex + 1);
  const bodyIsSpaceY = spacing.startsWith('space-y');

  return (
    <div className={shellClass}>
      {before}
      <div className="shrink-0">{title}</div>
      <div
        className={cn(
          'min-h-0 flex-1',
          fillViewport ? 'overflow-hidden' : 'overflow-y-auto',
          bodyIsSpaceY ? spacing : cn('flex flex-col', spacing)
        )}
      >
        {after}
      </div>
    </div>
  );
}

export function PageScroll({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('min-h-0 flex-1 overflow-y-auto', className)}>{children}</div>;
}
