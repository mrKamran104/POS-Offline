import { Button } from '@/components/ui/button';
import { DeveloperFooter } from '@/components/DeveloperFooter';
import { PageShell, PageScroll } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import {
  DEVELOPER,
  PAYILO_LOGO,
  PRODUCT,
  SOFTWARE_ABOUT,
  SOFTWARE_FEATURES,
} from '@/lib/aboutMeta';
import {
  ShoppingCart,
  Package,
  Users,
  RotateCcw,
  BarChart3,
  Monitor,
  ExternalLink,
  Info,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const FEATURE_ICONS = [ShoppingCart, Package, Users, RotateCcw, BarChart3, Monitor] as const;

function Panel({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('rounded-md border border-border bg-card overflow-hidden', className)}>
      <div className="border-b border-primary/15 bg-primary/[0.06] px-3 py-1.5">
        <h2 className="text-xs font-bold uppercase tracking-wide text-primary">{title}</h2>
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

export default function About() {
  return (
    <div className="relative min-h-0 flex-1 flex flex-col pb-16">
      <PageShell fillViewport className="pb-0">
        <PageTitleBar title="About" icon={Info} subtitle={`${PRODUCT.name} · ${PRODUCT.tagline}`} />

        <PageScroll>
          <div className="space-y-3 pb-4 pt-1">
            <div className="rounded-md border border-border bg-card overflow-hidden">
              <div className="flex flex-col sm:flex-row items-center gap-4 px-4 py-5 sm:px-6">
                <img
                  src={PAYILO_LOGO}
                  alt={PRODUCT.name}
                  className="h-14 sm:h-16 w-auto max-w-[240px] object-contain"
                />
                <div className="min-w-0 text-center sm:text-left sm:border-l sm:border-border sm:pl-5">
                  <p className="text-base font-bold text-foreground">{PRODUCT.name}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">{PRODUCT.tagline}</p>
                  <p className="text-[11px] text-muted-foreground mt-2 max-w-xl leading-relaxed">
                    {SOFTWARE_ABOUT}
                  </p>
                </div>
              </div>
            </div>

            <Panel title="What you can do">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-px rounded border border-border/70 overflow-hidden bg-border/70">
                {SOFTWARE_FEATURES.map((feature, i) => {
                  const Icon = FEATURE_ICONS[i] ?? Package;
                  return (
                    <div
                      key={feature.title}
                      className="flex gap-2.5 bg-card px-3 py-2.5"
                    >
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-primary/20 bg-primary/[0.06] text-primary">
                        <Icon className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold">{feature.title}</p>
                        <p className="text-[10px] text-muted-foreground mt-0.5 leading-relaxed">
                          {feature.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Panel>

            <Panel title="Developer">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="space-y-1 text-xs text-muted-foreground max-w-2xl">
                  <p>{DEVELOPER.shortBio}</p>
                  <p>
                    Questions or custom features? Visit{' '}
                    <a
                      href={DEVELOPER.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-primary hover:underline inline-flex items-center gap-1"
                    >
                      {DEVELOPER.label}
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </p>
                </div>
                <Button variant="outline" size="sm" className="h-8 shrink-0" asChild>
                  <a href={DEVELOPER.url} target="_blank" rel="noopener noreferrer">
                    {DEVELOPER.name}
                  </a>
                </Button>
              </div>
            </Panel>
          </div>
        </PageScroll>
      </PageShell>

      <DeveloperFooter withSidebar />
    </div>
  );
}
