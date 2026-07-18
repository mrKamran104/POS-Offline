import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { DeveloperFooter } from '@/components/DeveloperFooter';
import { PageShell } from '@/components/PageShell';
import {
  DEVELOPER,
  PAYILO_LOGO,
  PRODUCT,
  SOFTWARE_ABOUT,
  SOFTWARE_FEATURES,
} from '@/lib/aboutMeta';
import {
  Code2,
  ShoppingCart,
  Package,
  Users,
  RotateCcw,
  BarChart3,
  Monitor,
  ExternalLink,
} from 'lucide-react';

const FEATURE_ICONS = [ShoppingCart, Package, Users, RotateCcw, BarChart3, Monitor] as const;

export default function About() {
  return (
    <div className="relative min-h-[calc(100vh-4rem)] pb-28">
      <PageShell className="space-y-8">
        <section className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-primary/8 via-background to-accent/20 px-6 py-10 md:px-12 md:py-14">
          <div className="flex flex-col items-center text-center gap-6">
            <img
              src={PAYILO_LOGO}
              alt={PRODUCT.name}
              className="h-20 sm:h-28 md:h-36 w-auto max-w-[min(100%,420px)] object-contain drop-shadow-sm"
            />
          </div>
        </section>

        <Card className="border-primary/10 shadow-sm">
          <CardHeader>
            <CardTitle className="text-xl">About this software</CardTitle>
            <CardDescription>What you can do with Payilo POS</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <p className="text-foreground/90 leading-relaxed">{SOFTWARE_ABOUT}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {SOFTWARE_FEATURES.map((feature, i) => {
                const Icon = FEATURE_ICONS[i] ?? Package;
                return (
                  <div
                    key={feature.title}
                    className="flex gap-3 rounded-xl border bg-card/50 p-4 transition-colors hover:bg-accent/30"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <p className="font-medium text-sm">{feature.title}</p>
                      <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                        {feature.description}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        <Card className="border-dashed bg-muted/20">
          <CardHeader>
            <CardTitle className="text-lg flex items-center gap-2">
              <Code2 className="w-5 h-5" />
              Developer
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1 text-sm text-muted-foreground max-w-2xl">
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
            <Button variant="outline" size="sm" asChild className="shrink-0">
              <a href={DEVELOPER.url} target="_blank" rel="noopener noreferrer">
                {DEVELOPER.name}
              </a>
            </Button>
          </CardContent>
        </Card>
      </PageShell>

      <DeveloperFooter withSidebar />
    </div>
  );
}
