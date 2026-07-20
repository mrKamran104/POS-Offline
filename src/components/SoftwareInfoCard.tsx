import { useAppInfo } from '@/hooks/useAppInfo';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Download, FolderOpen, RefreshCw, Loader2 } from 'lucide-react';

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
      <div className="p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge className="text-[10px] px-1.5 py-0 h-5 font-semibold tabular-nums">
            v{info?.appVersion || '1.0.0'}
          </Badge>
          {info?.schemaVersion != null && (
            <Badge variant="secondary" className="text-[10px] px-1.5 py-0 h-5 tabular-nums">
              DB v{info.schemaVersion}
            </Badge>
          )}
          <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-5">
            {isDesktop ? 'Desktop' : 'Web'}
          </Badge>
        </div>

        {isDesktop && (
          <div className="flex flex-wrap gap-1.5">
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={handleCheckUpdates}>
              <RefreshCw className="w-3 h-3 mr-1" />
              Check updates
            </Button>
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={openDataFolder}>
              <FolderOpen className="w-3 h-3 mr-1" />
              Data folder
            </Button>
          </div>
        )}

        {updateStatus && (
          <p className="text-[10px] text-muted-foreground border border-border/70 bg-muted/30 px-2 py-1">
            Update: {updateStatus.status}
            {updateStatus.version && ` → v${updateStatus.version}`}
            {updateStatus.percent != null && ` (${Math.round(updateStatus.percent)}%)`}
          </p>
        )}

        {updateStatus?.status === 'available' && (
          <Button size="sm" className="h-7 text-xs" onClick={() => downloadUpdate()}>
            <Download className="w-3 h-3 mr-1" />
            Download update
          </Button>
        )}

        {updateStatus?.status === 'downloaded' && (
          <Button size="sm" className="h-7 text-xs" onClick={() => installUpdate()}>
            Restart & install
          </Button>
        )}

        {isDesktop && info?.userDataDir && (
          <p className="text-[10px] text-muted-foreground break-all leading-relaxed border-t border-border/70 pt-2 font-mono">
            {info.userDataDir}/pos.db
          </p>
        )}
      </div>
    </div>
  );
}
