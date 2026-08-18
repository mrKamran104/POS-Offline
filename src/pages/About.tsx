import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { DeveloperFooter } from '@/components/DeveloperFooter';
import { PageShell, PageScroll } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { DEVELOPER, PAYILO_LOGO, SOFTWARE_FEATURES, SOFTWARE_HIGHLIGHTS } from '@/lib/aboutMeta';
import { useEditionBrand } from '@/hooks/useEditionBrand';
import { useAppInfo } from '@/hooks/useAppInfo';
import { getEditionBrand } from '@/lib/branding';
import {
  ShoppingCart,
  Package,
  Truck,
  Wallet,
  BarChart3,
  Monitor,
  ExternalLink,
  Info,
  Globe,
} from 'lucide-react';
import { ShopDetailsDialog } from '@/components/ShopDetailsDialog';
import { cn } from '@/lib/utils';

const FEATURE_ICONS = [ShoppingCart, Package, Truck, Wallet, BarChart3, Monitor] as const;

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
  const chrome = useEditionBrand();
  const { info } = useAppInfo();
  const product = getEditionBrand(chrome.edition);
  const logoSrc = PAYILO_LOGO;
  const version = info?.appVersion || import.meta.env.VITE_APP_VERSION || '1.0.0';

  return (
    <div className="relative min-h-0 flex-1 flex flex-col pb-14">
      <PageShell fillViewport>
        <PageTitleBar
          title="About"
          icon={Info}
          subtitle={`${chrome.name} · ${product.aboutTagline}`}
          actions={<ShopDetailsDialog />}
        />

        <PageScroll>
          <div className="space-y-3 pb-4 pt-1">
            <div className="overflow-hidden rounded-md border border-primary/20 bg-gradient-to-br from-primary/[0.09] via-card to-accent/10">
              <div className="flex flex-col items-center gap-4 px-4 py-6 sm:flex-row sm:items-center sm:gap-6 sm:px-6 sm:py-7">
                <div className="flex h-16 w-[200px] shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-background/80 px-3 py-2 shadow-sm sm:h-[72px] sm:w-[240px]">
                  <img
                    src={logoSrc}
                    alt={chrome.name}
                    className="h-full w-full object-contain object-center"
                  />
                </div>
                <div className="min-w-0 flex-1 text-center sm:text-left">
                  <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                    <p className="text-xl font-black tracking-tight text-foreground sm:text-2xl">
                      {chrome.name}
                    </p>
                    <Badge className="h-5 px-1.5 py-0 text-[10px] font-semibold tabular-nums">
                      v{version}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm font-medium text-primary">{product.aboutTagline}</p>
                  <p className="mt-2.5 max-w-2xl text-[12px] leading-relaxed text-muted-foreground">
                    {product.aboutBlurb}
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 sm:justify-start">
                    {SOFTWARE_HIGHLIGHTS.map((chip) => (
                      <span
                        key={chip}
                        className="rounded-full border border-primary/20 bg-background/70 px-2.5 py-0.5 text-[10px] font-semibold text-foreground/80"
                      >
                        {chip}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <Panel title="Capabilities">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {SOFTWARE_FEATURES.map((feature, i) => {
                  const Icon = FEATURE_ICONS[i] ?? Package;
                  return (
                    <div
                      key={feature.title}
                      className="flex gap-2.5 rounded-md border border-border/70 bg-muted/20 px-3 py-2.5 transition-colors hover:border-primary/25 hover:bg-primary/[0.04]"
                    >
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-primary/25 bg-primary/10 text-primary">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 pt-0.5">
                        <p className="text-xs font-bold text-foreground">{feature.title}</p>
                        <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                          {feature.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Panel>

            <Panel title="Support">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 max-w-2xl space-y-1.5 text-xs leading-relaxed text-muted-foreground">
                  <p className="font-medium text-foreground/90">{product.shortBio}</p>
                  <p>{DEVELOPER.supportLine}</p>
                  <p className="text-[11px]">
                    Website:{' '}
                    <a
                      href={DEVELOPER.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      {DEVELOPER.label}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </p>
                </div>
                <Button size="sm" className="h-9 shrink-0 font-semibold" asChild>
                  <a href={DEVELOPER.url} target="_blank" rel="noopener noreferrer">
                    <Globe className="mr-1.5 h-3.5 w-3.5" />
                    {DEVELOPER.ctaLabel}
                    <ExternalLink className="ml-1.5 h-3 w-3 opacity-70" />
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
