import { useAppInfo } from '@/hooks/useAppInfo';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Download, FolderOpen, RefreshCw, Loader2, HardDriveDownload } from 'lucide-react';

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
    backupDatabase,
  } = useAppInfo();
  const { toast } = useToast();

  const handleCheckUpdates = async () => {
    const result = await checkForUpdates();
    if (result.status === 'dev' || result.status === 'web') {
      toast({ title: result.message || 'Desktop app required for auto-updates' });
    } else if (result.status === 'error') {
      toast({ title: result.message || 'Update check failed', variant: 'destructive' });
    } else if (result.status === 'available') {
      const version = result.version || result.updateInfo;
      toast({
        title: version ? `Update available · v${version}` : 'Update available',
      });
    } else if (result.status === 'not-available' || result.status === 'up-to-date') {
      toast({ title: result.message || 'You are up to date' });
    } else {
      toast({ title: result.message || 'Checking for updates…' });
    }
  };

  const handleOpenDataFolder = async () => {
    const result = await openDataFolder();
    if (!result.ok) {
      toast({
        title: result.error || 'Could not open data folder',
        variant: 'destructive',
      });
    }
  };

  const handleBackupDatabase = async () => {
    const result = await backupDatabase();
    if (result.cancelled) return;
    if (!result.ok) {
      toast({ title: result.error || 'Backup failed', variant: 'destructive' });
      return;
    }
    toast({
      title: 'Backup saved',
      description: result.path ? result.path : 'Database copied successfully',
    });
  };

  const dbPath =
    info?.dbPath ||
    (info?.userDataDir || info?.dataDir
      ? `${(info.userDataDir || info.dataDir || '').replace(/[\\/]+$/, '')}${
          (info.userDataDir || info.dataDir || '').includes('\\') ? '\\' : '/'
        }pos.db`
      : null);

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
    <div className="rounded-md border border-border bg-card overflow-hidden">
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
            {isDesktop ? (info?.platform === 'darwin' ? 'Mac' : info?.platform === 'win32' ? 'Windows' : 'Desktop') : 'Web'}
          </Badge>
        </div>

        {isDesktop && (
          <div className="flex flex-wrap gap-1.5">
            <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={handleCheckUpdates}>
              <RefreshCw className="w-3 h-3 mr-1" />
              Check updates
            </Button>
            {info?.lanRole !== 'client' && (
              <>
                <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => void handleOpenDataFolder()}>
                  <FolderOpen className="w-3 h-3 mr-1" />
                  Data folder
                </Button>
                <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => void handleBackupDatabase()}>
                  <HardDriveDownload className="w-3 h-3 mr-1" />
                  {info?.dbProvider === 'postgresql' ? 'Backup PostgreSQL' : 'Backup SQLite'}
                </Button>
              </>
            )}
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
          <Button type="button" size="sm" className="h-7 text-xs" onClick={() => downloadUpdate()}>
            <Download className="w-3 h-3 mr-1" />
            Download update
          </Button>
        )}

        {updateStatus?.status === 'downloaded' && (
          <Button type="button" size="sm" className="h-7 text-xs" onClick={() => installUpdate()}>
            Restart & install
          </Button>
        )}

        {isDesktop && info?.lanRole === 'client' && info?.lanServerUrl && (
          <p className="text-[10px] text-muted-foreground break-all leading-relaxed border-t border-border/70 pt-2 font-mono">
            Main PC {info.lanServerUrl}
          </p>
        )}
        {isDesktop && info?.lanRole !== 'client' && info?.dbProvider === 'postgresql' && (
          <p className="text-[10px] text-muted-foreground break-all leading-relaxed border-t border-border/70 pt-2">
            PostgreSQL (backup uses pg_dump on this PC)
          </p>
        )}
        {isDesktop && info?.lanRole !== 'client' && info?.dbProvider !== 'postgresql' && dbPath && (
          <p className="text-[10px] text-muted-foreground break-all leading-relaxed border-t border-border/70 pt-2 font-mono">
            {dbPath}
          </p>
        )}
      </div>
    </div>
  );
}
