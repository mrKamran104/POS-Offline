import { useAppInfo } from '@/hooks/useAppInfo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import {
  DEVELOPER,
  PAYILO_LOGO,
  PRODUCT,
  SOFTWARE_ABOUT,
  SOFTWARE_FEATURES,
} from '@/lib/aboutMeta';
import {
  Loader2,
  Download,
  FolderOpen,
  RefreshCw,
  HardDrive,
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
  const {
    info,
    loading,
    updateStatus,
    isDesktop,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    openDataFolder,
  } = useAppInfo();
  const { toast } = useToast();
  const year = new Date().getFullYear();

  const handleCheckUpdates = async () => {
    const result = await checkForUpdates();
    if (result.status === 'dev' || result.status === 'web') {
      toast({ title: result.message || 'Desktop app required for auto-updates' });
    } else if (result.status === 'error') {
      toast({ title: result.message || 'Update check failed', variant: 'destructive' });
    } else {
      toast({ title: 'Checking for updates...' });
    }
  };

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="relative min-h-[calc(100vh-4rem)] pb-28">
      <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-8">
        {/* Hero — large logo + product name */}
        <section className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-primary/8 via-background to-accent/20 px-6 py-10 md:px-12 md:py-14">
          <div className="flex flex-col items-center text-center gap-6">
            <img
              src={PAYILO_LOGO}
              alt={PRODUCT.name}
              className="h-20 sm:h-28 md:h-36 w-auto max-w-[min(100%,420px)] object-contain drop-shadow-sm"
            />
            {/* <div className="space-y-2 max-w-2xl">
              <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-foreground">
                {PRODUCT.name}
              </h1>
              <p className="text-base md:text-lg text-muted-foreground">{PRODUCT.tagline}</p>
            </div> */}
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* About — hard-coded software text */}
          <Card className="lg:col-span-2 border-primary/10 shadow-sm">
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

          {/* Software info */}
          <Card className="shadow-sm h-fit">
            <CardHeader>
              <CardTitle className="text-xl flex items-center gap-2">
                <HardDrive className="w-5 h-5 text-primary" />
                Software info
              </CardTitle>
              <CardDescription>
                {isDesktop ? 'Installed desktop application' : 'Web application'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="flex flex-wrap gap-2">
                <Badge className="text-sm px-3 py-1">v{info?.appVersion || '1.0.0'}</Badge>
                {info?.schemaVersion != null && (
                  <Badge variant="secondary">DB v{info.schemaVersion}</Badge>
                )}
                <Badge variant="outline">{isDesktop ? 'Desktop' : 'Web'}</Badge>
              </div>

              {isDesktop && (
                <div className="flex flex-col gap-2">
                  <Button variant="outline" size="sm" className="justify-start" onClick={handleCheckUpdates}>
                    <RefreshCw className="w-4 h-4 mr-2" />
                    Check for updates
                  </Button>
                  <Button variant="outline" size="sm" className="justify-start" onClick={openDataFolder}>
                    <FolderOpen className="w-4 h-4 mr-2" />
                    Open data folder
                  </Button>
                </div>
              )}

              {updateStatus && (
                <p className="text-xs text-muted-foreground rounded-lg bg-muted/50 p-3">
                  Update: {updateStatus.status}
                  {updateStatus.version && ` → v${updateStatus.version}`}
                  {updateStatus.percent != null && ` (${Math.round(updateStatus.percent)}%)`}
                </p>
              )}

              {updateStatus?.status === 'available' && (
                <Button size="sm" className="w-full" onClick={() => downloadUpdate()}>
                  <Download className="w-4 h-4 mr-2" />
                  Download update
                </Button>
              )}

              {updateStatus?.status === 'downloaded' && (
                <Button size="sm" className="w-full" onClick={() => installUpdate()}>
                  Restart & install
                </Button>
              )}

              {isDesktop && info?.userDataDir && (
                <p className="text-[11px] text-muted-foreground break-all leading-relaxed border-t pt-3">
                  Local database: {info.userDataDir}/pos.db
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Developer */}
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
      </div>

      {/* Fixed footer — does not scroll with content */}
      <footer className="fixed bottom-0 left-0 right-0 md:left-64 z-30 border-t bg-background/95 backdrop-blur-md supports-[backdrop-filter]:bg-background/80 shadow-[0_-4px_24px_-8px_rgba(0,0,0,0.08)]">
        <div className="max-w-7xl mx-auto px-4 md:px-8 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-center sm:text-left">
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
    </div>
  );
}
