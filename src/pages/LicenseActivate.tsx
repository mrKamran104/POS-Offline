import { useState } from 'react';
import { useNavigate, Navigate } from 'react-router-dom';
import { Monitor, Copy, RefreshCw } from 'lucide-react';
import { useLicense } from '@/hooks/useLicense';
import { BrandLogo } from '@/components/BrandLogo';
import { DeveloperFooter } from '@/components/DeveloperFooter';
import { BRAND } from '@/lib/branding';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';

export default function LicenseActivate() {
  const { status, device, activate, registerDevice, refresh, isLocked, isDesktop } = useLicense();
  const [token, setToken] = useState('');
  const [shopName, setShopName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();
  const navigate = useNavigate();

  if (!isDesktop) {
    return <Navigate to="/auth" replace />;
  }

  const handleActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const result = await activate(token.trim());
      if (result.valid) {
        toast({ title: 'License activated', description: result.accountName || 'Thank you' });
        navigate('/');
      } else {
        toast({ variant: 'destructive', title: 'Activation failed', description: result.message });
      }
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Invalid license',
        description: err instanceof Error ? err.message : 'Could not verify license',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async () => {
    try {
      await registerDevice(shopName || undefined);
      toast({ title: 'Device registered', description: 'Visible in Payilo License Admin portal' });
    } catch (err) {
      toast({
        variant: 'destructive',
        title: 'Registration failed',
        description: err instanceof Error ? err.message : 'Check internet and license server URL',
      });
    }
  };

  const copyDeviceId = () => {
    if (device?.deviceId) {
      navigator.clipboard.writeText(device.deviceId);
      toast({ title: 'Device ID copied' });
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-background to-muted">
      <div className="flex-1 flex items-center justify-center p-4">
        <Card className="w-full max-w-lg">
        <CardHeader>
          <div className="flex items-center gap-3">
            <BrandLogo variant="mark" className="h-10 w-10" />
            <div>
              <CardTitle>Activate {BRAND.name}</CardTitle>
              <CardDescription>
                {isLocked
                  ? 'Your license has expired. Paste a new license token from your provider.'
                  : 'Register this device, then paste the license token from Payilo License Admin.'}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {status?.status === 'grace' && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              {status.message}
              {status.graceEndsAt && (
                <p className="mt-1 text-xs">Grace ends: {new Date(status.graceEndsAt).toLocaleString()}</p>
              )}
            </div>
          )}

          <div className="rounded-lg border bg-muted/40 p-4 space-y-2">
            <div className="flex items-center gap-2 text-sm font-medium">
              <Monitor className="h-4 w-4" />
              Device ID
            </div>
            <p className="font-mono text-xs break-all text-muted-foreground">{device?.deviceId || '…'}</p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" onClick={copyDeviceId}>
                <Copy className="h-3 w-3 mr-1" />
                Copy
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => refresh()}>
                <RefreshCw className="h-3 w-3 mr-1" />
                Refresh
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="shop">Shop name (for admin portal)</Label>
            <div className="flex gap-2">
              <Input
                id="shop"
                placeholder="My Shop"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
              />
              <Button type="button" variant="secondary" onClick={handleRegister}>
                Register online
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Requires internet. Device appears in License Admin → Devices.
            </p>
          </div>

          <form onSubmit={handleActivate} className="space-y-3">
            <Label htmlFor="token">License token</Label>
            <Textarea
              id="token"
              rows={5}
              placeholder="Paste license JWT from admin portal…"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              className="font-mono text-xs"
              required
            />
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? 'Verifying…' : 'Activate license'}
            </Button>
          </form>
        </CardContent>
      </Card>
      </div>
      <DeveloperFooter fixed={false} />
    </div>
  );
}
