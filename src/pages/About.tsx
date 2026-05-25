import { useAboutSettings } from '@/hooks/useAboutSettings';
import { useAppInfo } from '@/hooks/useAppInfo';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { Loader2, Building2, Download, FolderOpen, RefreshCw, HardDrive } from 'lucide-react';

export default function About() {
  const { settings, loading: aboutLoading } = useAboutSettings();
  const {
    info,
    loading: infoLoading,
    updateStatus,
    isDesktop,
    checkForUpdates,
    downloadUpdate,
    installUpdate,
    openDataFolder,
  } = useAppInfo();
  const { toast } = useToast();

  const loading = aboutLoading || infoLoading;

  const content = [settings.companyDescription, settings.additionalInfo]
    .filter(Boolean)
    .join('\n\n');

  const hasContent = Boolean(settings.logoUrl || content);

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

  const handleDownload = async () => {
    await downloadUpdate();
    toast({ title: 'Downloading update...' });
  };

  const handleInstall = async () => {
    await installUpdate();
  };

  if (loading) {
    return (
      <div className="p-4 md:p-8 flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-[calc(100vh-4rem)]">
      <div className="flex-1 p-4 md:p-8 max-w-3xl mx-auto w-full space-y-8">
        {/* App version & updates */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HardDrive className="w-5 h-5" />
              Payilo POS
            </CardTitle>
            <CardDescription>
              {isDesktop
                ? 'Desktop app — your shop data is stored safely on this computer'
                : 'Web mode — run the desktop app for offline use and updates'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              <Badge variant="default">App v{info?.appVersion || '1.0.0'}</Badge>
              {info?.schemaVersion != null && (
                <Badge variant="secondary">Database schema v{info.schemaVersion}</Badge>
              )}
              {isDesktop && <Badge variant="outline">Desktop</Badge>}
            </div>

            {isDesktop && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" size="sm" onClick={handleCheckUpdates}>
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Check for updates
                </Button>
                <Button variant="outline" size="sm" onClick={openDataFolder}>
                  <FolderOpen className="w-4 h-4 mr-2" />
                  Open data folder
                </Button>
              </div>
            )}

            {updateStatus && (
              <p className="text-sm text-muted-foreground">
                Update: {updateStatus.status}
                {updateStatus.version && ` → v${updateStatus.version}`}
                {updateStatus.percent != null && ` (${Math.round(updateStatus.percent)}%)`}
              </p>
            )}

            {updateStatus?.status === 'available' && (
              <Button size="sm" onClick={handleDownload}>
                <Download className="w-4 h-4 mr-2" />
                Download update
              </Button>
            )}

            {updateStatus?.status === 'downloaded' && (
              <Button size="sm" onClick={handleInstall}>
                Restart & install update
              </Button>
            )}

            {isDesktop && info?.userDataDir && (
              <p className="text-xs text-muted-foreground break-all">
                Data location: {info.userDataDir}/pos.db
              </p>
            )}
          </CardContent>
        </Card>

        {/* Company about */}
        {!hasContent ? (
          <div className="text-center py-12">
            <Building2 className="w-16 h-16 mx-auto text-muted-foreground mb-6" />
            <h2 className="text-2xl font-semibold text-foreground mb-2">About your shop</h2>
            <p className="text-muted-foreground">No company information has been added yet.</p>
            <p className="text-sm text-muted-foreground mt-1">
              Admin can update this in Settings → Admin.
            </p>
          </div>
        ) : (
          <article className="space-y-8">
            {settings.logoUrl && (
              <div className="flex justify-center">
                <img
                  src={settings.logoUrl}
                  alt="Company logo"
                  className="max-h-32 object-contain"
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                  }}
                />
              </div>
            )}

            <header className="space-y-3">
              <h2 className="text-2xl md:text-3xl font-bold text-foreground">About</h2>
              {content && (
                <p className="text-foreground/80 whitespace-pre-wrap leading-relaxed text-base md:text-lg">
                  {content}
                </p>
              )}
            </header>
          </article>
        )}
      </div>

      {settings.developerFooterHtml && (
        <footer className="sticky bottom-0 w-full bg-muted/80 backdrop-blur-sm border-t border-border py-3 px-4">
          <div
            className="max-w-3xl mx-auto text-center text-sm text-muted-foreground"
            dangerouslySetInnerHTML={{ __html: settings.developerFooterHtml }}
          />
        </footer>
      )}
    </div>
  );
}
