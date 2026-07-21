import { useState } from 'react';
import { Loader2, Wifi } from 'lucide-react';
import { useLicense } from '@/hooks/useLicense';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { getErrorMessage } from '@/lib/errors';

const DEVICE_LABELS = ['Admin PC', 'Cashier PC', 'Inventory PC', 'Back Office', 'Other'];

type Mode = 'activate' | 'validate';

interface LicenseActivationFormProps {
  mode: Mode;
  onSuccess?: () => void;
  compact?: boolean;
}

export function LicenseActivationForm({ mode, onSuccess, compact }: LicenseActivationFormProps) {
  const { activate, validateOnline } = useLicense();
  const [licenseKey, setLicenseKey] = useState('');
  const [deviceLabel, setDeviceLabel] = useState('Cashier PC');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleActivate = async () => {
    if (!licenseKey.trim()) {
      setError('Enter a license key');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const result = await activate(licenseKey, deviceLabel);
      if (result.locked && result.status !== 'validation_required') {
        setError(result.message || 'Activation failed');
      } else {
        onSuccess?.();
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Activation failed'));
    } finally {
      setLoading(false);
    }
  };

  const handleValidate = async () => {
    setError('');
    setLoading(true);
    try {
      const result = await validateOnline();
      if (result.locked) {
        setError(
          result.message ||
            'Validation failed. If you already paid, ask support to approve renewal first.'
        );
      } else {
        onSuccess?.();
      }
    } catch (err) {
      const msg = getErrorMessage(err, 'Validation failed');
      if (msg.toLowerCase().includes('renewal') || msg.toLowerCase().includes('expired')) {
        setError(`${msg} Contact support after payment is verified.`);
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  if (mode === 'validate') {
    return (
      <div className={compact ? 'space-y-3' : 'space-y-4'}>
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Button type="button" className="w-full" onClick={handleValidate} disabled={loading}>
          {loading ? (
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          ) : (
            <Wifi className="mr-2 h-4 w-4" />
          )}
          {loading ? 'Validating…' : 'Connect & validate license'}
        </Button>
      </div>
    );
  }

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      <div className="space-y-2">
        <Label htmlFor="license-key">License key</Label>
        <Input
          id="license-key"
          placeholder="PAYILO-XXXX-XXXX-XXXX"
          value={licenseKey}
          onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
          className="font-mono uppercase tracking-wide"
          autoComplete="off"
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              void handleActivate();
            }
          }}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="device-label">This computer</Label>
        <Select value={deviceLabel} onValueChange={setDeviceLabel}>
          <SelectTrigger id="device-label">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {DEVICE_LABELS.map((label) => (
              <SelectItem key={label} value={label}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Button
        type="button"
        className="w-full"
        disabled={loading || !licenseKey.trim()}
        onClick={() => void handleActivate()}
      >
        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {loading ? 'Activating…' : 'Activate license'}
      </Button>
    </div>
  );
}
