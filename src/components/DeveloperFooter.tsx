import { ExternalLink, Globe } from 'lucide-react';
import { DEVELOPER } from '@/lib/aboutMeta';
import { BRAND_WEBSITE, getEditionBrand, resolveBuildEdition } from '@/lib/branding';

type DeveloperFooterProps = {
  /** Offset for main app sidebar (About page). */
  withSidebar?: boolean;
  /** Fixed at viewport bottom (About). Inline at page bottom for auth/license. */
  fixed?: boolean;
};

export function DeveloperFooter({ withSidebar = false, fixed = true }: DeveloperFooterProps) {
  const year = new Date().getFullYear();
  const brand = getEditionBrand(resolveBuildEdition());

  const positionClass = fixed
    ? `fixed bottom-0 left-0 right-0 z-30${withSidebar ? ' md:left-[var(--app-sidebar-w,220px)]' : ''}`
    : 'shrink-0';

  return (
    <footer
      className={`${positionClass} border-t border-primary/10 bg-gradient-to-r from-primary/[0.06] via-background/95 to-accent/10 backdrop-blur-md supports-[backdrop-filter]:bg-background/85`}
    >
      <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-1.5 px-4 py-1.5 sm:flex-row sm:gap-2 md:px-8">
        <p className="text-center text-[11px] leading-snug text-muted-foreground sm:text-left">
          © {year}{' '}
          <span className="font-semibold text-foreground/80">{brand.name}</span>
          <span className="mx-1.5 text-border">·</span>
          All rights reserved
        </p>

        <a
          href={BRAND_WEBSITE}
          target="_blank"
          rel="noopener noreferrer"
          className="group inline-flex items-center gap-1.5 rounded-md border border-primary/20 bg-background/80 px-2.5 py-1 text-[11px] font-medium leading-none text-primary transition-colors hover:border-primary/40 hover:bg-primary/10"
        >
          <Globe className="h-3 w-3 shrink-0 opacity-80" aria-hidden />
          <span>{DEVELOPER.label}</span>
          <ExternalLink className="h-3 w-3 shrink-0 opacity-50 transition-opacity group-hover:opacity-90" aria-hidden />
        </a>
      </div>
    </footer>
  );
}
