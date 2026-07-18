import { DEVELOPER, PRODUCT } from '@/lib/aboutMeta';

type DeveloperFooterProps = {
  /** Offset for main app sidebar (About page). */
  withSidebar?: boolean;
  /** Fixed at viewport bottom (About). Inline at page bottom for auth/license. */
  fixed?: boolean;
};

export function DeveloperFooter({ withSidebar = false, fixed = true }: DeveloperFooterProps) {
  const year = new Date().getFullYear();

  const positionClass = fixed
    ? `fixed bottom-0 left-0 right-0 z-30${withSidebar ? ' md:left-[var(--app-sidebar-w,220px)]' : ''}`
    : 'shrink-0';

  return (
    <footer
      className={`${positionClass} border-t bg-background/95 backdrop-blur-md supports-[backdrop-filter]:bg-background/80 shadow-[0_-4px_24px_-8px_rgba(0,0,0,0.08)]`}
    >
      <div className="max-w-7xl mx-auto px-4 md:px-8 py-3 flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
        <p className="text-xs text-muted-foreground">
          © {year} {PRODUCT.name}. All rights reserved.
        </p>
        <p className="text-xs text-muted-foreground">
          Developed by{' '}
          <a
            href={DEVELOPER.url}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium text-foreground/80 hover:text-primary transition-colors"
          >
            {DEVELOPER.name}
          </a>
          {' · '}
          <a
            href={PRODUCT.website}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-primary transition-colors"
          >
            {DEVELOPER.label}
          </a>
        </p>
      </div>
    </footer>
  );
}
