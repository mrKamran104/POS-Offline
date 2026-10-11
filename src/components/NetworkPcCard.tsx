import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { isDesktopApp } from '@/lib/isDesktop';
import { Network, Loader2 } from 'lucide-react';

type LanConfig = {
  role: 'server' | 'client';
  lanShare: boolean;
  port: number;
  serverUrl: string;
  ipv4: string[];
};

export function NetworkPcCard() {
  const { toast } = useToast();
  const isDesktop = isDesktopApp();
  const [cfg, setCfg] = useState<LanConfig | null>(null);
  const [role, setRole] = useState<'server' | 'client'>('server');
  const [lanShare, setLanShare] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (!isDesktop || !window.electronAPI?.getLanConfig) return;
    void window.electronAPI.getLanConfig().then((c) => {
      setCfg(c);
      setRole(c.role);
      setLanShare(c.lanShare);
      setServerUrl(c.serverUrl || '');
    });
  }, [isDesktop]);

  if (!isDesktop || !window.electronAPI?.getLanConfig) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      const result = await window.electronAPI.saveLanConfig({
        role,
        lanShare: role === 'server' ? lanShare : false,
        port: cfg?.port || 3001,
        serverUrl,
      });
      if (!result.ok) {
        toast({ title: result.error || 'Could not save', variant: 'destructive' });
        return;
      }
      toast({
        title: 'Network settings saved',
        description: 'Restart the app to apply. Other tills must use the same shop data.',
      });
    } finally {
      setSaving(false);
    }
  };

  const listenUrls =
    role === 'server' && lanShare
      ? (cfg?.ipv4 || []).map((ip) => `http://${ip}:${cfg?.port || 3001}`)
      : [];

  return (
    <div className="rounded-md border border-border bg-card overflow-hidden">
      <div className="border-b border-primary/15 bg-primary/[0.06] px-3 py-1.5 flex items-center gap-1.5">
        <Network className="h-3.5 w-3.5 text-primary" />
        <h2 className="text-xs font-bold uppercase tracking-wide text-primary">This PC on LAN</h2>
      </div>
      <div className="p-3 space-y-3 text-sm">
        <p className="text-xs text-muted-foreground leading-relaxed">
          One main PC stores the database. Extra tills connect over Wi‑Fi/LAN — no internet required.
        </p>
        <div className="space-y-1.5">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="lan-role"
              checked={role === 'server'}
              onChange={() => setRole('server')}
            />
            <span>Main PC (this till + database)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="radio"
              name="lan-role"
              checked={role === 'client'}
              onChange={() => setRole('client')}
            />
            <span>Extra till (connect to main PC)</span>
          </label>
        </div>

        {role === 'server' && (
          <>
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <Checkbox checked={lanShare} onCheckedChange={(v) => setLanShare(v === true)} />
              <span>Share this PC on LAN (other tills)</span>
            </label>
            {lanShare && listenUrls.length > 0 && (
              <p className="text-[11px] font-mono text-muted-foreground break-all">
                Other PCs: {listenUrls.join(' · ')}
              </p>
            )}
            {lanShare && listenUrls.length === 0 && (
              <p className="text-[11px] text-muted-foreground">
                Connect Ethernet/Wi‑Fi, then restart. Allow port {cfg?.port || 3001} in the firewall.
              </p>
            )}
          </>
        )}

        {role === 'client' && (
          <div className="space-y-1">
            <Label htmlFor="lan-server-url">Main PC address</Label>
            <Input
              id="lan-server-url"
              className="h-8 font-mono text-xs"
              placeholder="http://192.168.1.10:3001"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
            />
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          <Button type="button" size="sm" className="h-7 text-xs" disabled={saving} onClick={() => void handleSave()}>
            Save
          </Button>
          {role === 'client' && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              disabled={testing || !serverUrl.trim()}
              onClick={() => {
                void (async () => {
                  setTesting(true);
                  try {
                    const base = serverUrl.trim().replace(/\/$/, '');
                    const ctrl = new AbortController();
                    const kill = window.setTimeout(() => ctrl.abort(), 4000);
                    const res = await fetch(`${base}/api/health`, {
                      method: 'GET',
                      signal: ctrl.signal,
                      cache: 'no-store',
                    });
                    window.clearTimeout(kill);
                    if (!res.ok) {
                      toast({
                        title: 'Main PC not ready',
                        description: `Health check returned HTTP ${res.status}. Is Share on LAN enabled on the main PC?`,
                        variant: 'destructive',
                      });
                      return;
                    }
                    toast({
                      title: 'Main PC reachable',
                      description: `${base} responded. Save and restart this till to use it.`,
                    });
                  } catch {
                    toast({
                      title: 'Cannot reach main PC',
                      description:
                        'Check the address, that the main PC is on, and Windows Firewall allows port 3001.',
                      variant: 'destructive',
                    });
                  } finally {
                    setTesting(false);
                  }
                })();
              }}
            >
              {testing ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : null}
              Check main PC
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-xs"
            onClick={() => void window.electronAPI?.relaunchApp()}
          >
            Restart app
          </Button>
        </div>
      </div>
    </div>
  );
}
