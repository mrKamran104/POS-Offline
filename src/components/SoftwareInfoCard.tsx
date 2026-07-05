import { useAppInfo } from '@/hooks/useAppInfo';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Download, FolderOpen, RefreshCw, HardDrive, Loader2 } from 'lucide-react';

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
      <Card className="shadow-sm">
        <CardContent className="py-10 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-primary" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="shadow-sm h-full">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <HardDrive className="w-5 h-5 text-primary" />
          Software info
        </CardTitle>
        <CardDescription>
          {isDesktop ? 'Installed desktop application' : 'Web application'} — version, updates & data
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
          <div className="flex flex-col sm:flex-row gap-2">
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
          <Button size="sm" className="w-full sm:w-auto" onClick={() => downloadUpdate()}>
            <Download className="w-4 h-4 mr-2" />
            Download update
          </Button>
        )}

        {updateStatus?.status === 'downloaded' && (
          <Button size="sm" className="w-full sm:w-auto" onClick={() => installUpdate()}>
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
  );
}
