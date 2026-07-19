import { useAppInfo } from '@/hooks/useAppInfo';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Download, FolderOpen, RefreshCw, Loader2 } from 'lucide-react';
import { DatabaseBackupSection } from '@/components/DatabaseBackupCard';

export function SoftwareInfoCard() {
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
      <div className="rounded-md border border-border bg-card overflow-hidden">
        <div className="border-b border-primary/15 bg-primary/[0.06] px-3 py-1.5">
          <h2 className="text-xs font-bold uppercase tracking-wide text-primary">Software info</h2>
        </div>
        <div className="py-8 flex justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-md border border-border bg-card overflow-hidden h-full">
      <div className="border-b border-primary/15 bg-primary/[0.06] px-3 py-1.5">
        <h2 className="text-xs font-bold uppercase tracking-wide text-primary">Software info</h2>
      </div>
      <div className="p-3 space-y-3">
        <p className="text-[10px] text-muted-foreground -mt-0.5">
          {isDesktop ? 'Installed desktop application' : 'Web application'} — version, updates,
          backup &amp; data
        </p>

        <div className="flex flex-wrap gap-1.5">
          <Badge className="text-xs px-2 py-0.5">v{info?.appVersion || '1.0.0'}</Badge>
          {info?.schemaVersion != null && (
            <Badge variant="secondary" className="text-xs">
              DB v{info.schemaVersion}
            </Badge>
          )}
          <Badge variant="outline" className="text-xs">
            {isDesktop ? 'Desktop' : 'Web'}
          </Badge>
        </div>

        {isDesktop && (
          <div className="flex flex-wrap gap-1.5">
            <Button variant="outline" size="sm" className="h-8" onClick={handleCheckUpdates}>
              <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
              Check updates
            </Button>
            <Button variant="outline" size="sm" className="h-8" onClick={openDataFolder}>
              <FolderOpen className="w-3.5 h-3.5 mr-1.5" />
              Data folder
            </Button>
          </div>
        )}

        {updateStatus && (
          <p className="text-[10px] text-muted-foreground rounded border border-border/70 bg-muted/40 px-2 py-1.5">
            Update: {updateStatus.status}
            {updateStatus.version && ` → v${updateStatus.version}`}
            {updateStatus.percent != null && ` (${Math.round(updateStatus.percent)}%)`}
          </p>
        )}

        {updateStatus?.status === 'available' && (
          <Button size="sm" className="h-8" onClick={() => downloadUpdate()}>
            <Download className="w-3.5 h-3.5 mr-1.5" />
            Download update
          </Button>
        )}

        {updateStatus?.status === 'downloaded' && (
          <Button size="sm" className="h-8" onClick={() => installUpdate()}>
            Restart & install
          </Button>
        )}

        {isDesktop && info?.userDataDir && (
          <p className="text-[10px] text-muted-foreground break-all leading-relaxed border-t border-border/70 pt-2">
            Local database: {info.userDataDir}/pos.db
          </p>
        )}

        <DatabaseBackupSection />
      </div>
    </div>
  );
}
