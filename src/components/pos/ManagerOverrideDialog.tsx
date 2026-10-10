import { useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { Loader2, ShieldAlert } from 'lucide-react';
import { api } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  onVerified: (pin: string) => void;
};

export function ManagerOverrideDialog({
  open,
  onOpenChange,
  title = 'Manager override',
  description = 'Enter manager PIN to allow sale of expired or missing-expiry items.',
  onVerified,
}: Props) {
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const openRef = useRef(open);
  openRef.current = open;

  const clearAfterClose = () => {
    window.setTimeout(() => {
      if (!openRef.current) {
        setPin('');
        setError('');
      }
    }, 220);
  };

  const submit = async () => {
    setLoading(true);
    setError('');
    try {
      await api.verifyManagerPin(pin);
      onVerified(pin);
      onOpenChange(false);
      clearAfterClose();
    } catch (e: unknown) {
      setError(getErrorMessage(e, 'Invalid PIN'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) clearAfterClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-amber-600" />
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <Label htmlFor="manager-pin">Manager PIN</Label>
          <PasswordInput
            id="manager-pin"
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submit();
            }}
            placeholder="4–6 digits"
            className="font-mono tracking-widest"
            toggleLabel="Show PIN"
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={loading || pin.length < 4 || pin.length > 6} onClick={() => void submit()}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Authorize'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
