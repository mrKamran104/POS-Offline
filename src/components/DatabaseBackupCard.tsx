import { useCallback, useEffect, useState } from 'react';
import { DatabaseBackup, Download, Loader2, RotateCcw, FolderOpen } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { isDesktopApp } from '@/lib/isDesktop';

type BackupRow = { filename: string; size: number; createdAt: string };

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function formatWhen(iso: string) {
  try {
    return new Date(iso).toLocaleString(undefined, {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function triggerBrowserDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function DatabaseBackupCard() {
  const { user } = useAuth();
  const { toast } = useToast();
  const isDesktop = isDesktopApp();
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);
  const [recent, setRecent] = useState<BackupRow[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const refreshList = useCallback(async () => {
    setLoadingList(true);
    try {
      const rows = await api.listBackups();
      setRecent(rows);
    } catch {
      setRecent([]);
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  const handleBackup = async () => {
    if (!user?.id) {
      toast({ title: 'Sign in required', variant: 'destructive' });
      return;
    }

    setBusy('backup');
    try {
      if (isDesktop && window.electronAPI?.backupDatabase) {
        const result = await window.electronAPI.backupDatabase(user.id);
        if (result.canceled) return;
        if (!result.ok) {
          throw new Error(result.error || 'Backup failed');
        }
        toast({
          title: 'Backup saved',
          description: result.path || result.filename || 'Database backup created.',
        });
      } else {
        const { blob, filename } = await api.downloadBackup();
        triggerBrowserDownload(blob, filename);
        toast({ title: 'Backup downloaded', description: filename });
      }
      await refreshList();
    } catch (error) {
      toast({
        title: 'Backup failed',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  const handleRestore = async () => {
    if (!isDesktop || !window.electronAPI?.restoreDatabase) {
      toast({
        title: 'Desktop app required',
        description: 'Restore is available in the Payilo POS desktop app.',
        variant: 'destructive',
      });
      return;
    }

    setBusy('restore');
    try {
      const result = await window.electronAPI.restoreDatabase();
      if (result.canceled) return;
      if (!result.ok) {
        throw new Error(result.error || 'Restore failed');
      }
      toast({
        title: 'Database restored',
        description: 'App is reloading with the backup data.',
      });
    } catch (error) {
      toast({
        title: 'Restore failed',
        description: error instanceof Error ? error.message : 'Unknown error',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-md border border-border bg-card overflow-hidden h-full">
      <div className="border-b border-primary/15 bg-primary/[0.06] px-3 py-1.5">
        <h2 className="text-xs font-bold uppercase tracking-wide text-primary">
          Backup / Restore
        </h2>
      </div>
      <div className="p-3 space-y-3">
        <p className="text-[10px] text-muted-foreground -mt-0.5">
          Save a full shop database copy, or restore from a previous `.db` backup.
          {isDesktop
            ? ' Restore restarts the app after replacing data.'
            : ' Restore requires the desktop app.'}
        </p>

        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            className="h-8"
            disabled={!!busy}
            onClick={() => void handleBackup()}
          >
            {busy === 'backup' ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5 mr-1.5" />
            )}
            Backup now
          </Button>

          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8"
            disabled={!!busy || !isDesktop}
            onClick={() => void handleRestore()}
          >
            {busy === 'restore' ? (
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
            ) : (
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
            )}
            Restore…
          </Button>

          {isDesktop && (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-8"
              disabled={!!busy}
              onClick={() => window.electronAPI?.openDataFolder?.()}
            >
              <FolderOpen className="w-3.5 h-3.5 mr-1.5" />
              Data folder
            </Button>
          )}
        </div>

        <div className="rounded border border-border/70 overflow-hidden">
          <div className="flex items-center gap-1.5 border-b bg-muted/40 px-2.5 py-1">
            <DatabaseBackup className="h-3.5 w-3.5 text-primary" />
            <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
              Recent local backups
            </span>
          </div>
          {loadingList ? (
            <div className="flex justify-center py-4">
              <Loader2 className="h-4 w-4 animate-spin text-primary" />
            </div>
          ) : recent.length === 0 ? (
            <p className="px-2.5 py-3 text-[11px] text-muted-foreground">
              No backups yet. Click Backup now to create one.
            </p>
          ) : (
            <ul className="divide-y divide-border/70 max-h-36 overflow-auto">
              {recent.map((row) => (
                <li
                  key={row.filename}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]"
                >
                  <span className="min-w-0 truncate font-medium" title={row.filename}>
                    {row.filename}
                  </span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {formatBytes(row.size)} · {formatWhen(row.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
