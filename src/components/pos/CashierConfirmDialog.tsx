import { useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { Loader2, UserCheck } from 'lucide-react';
import { api } from '@/lib/api';
import { getErrorMessage } from '@/lib/errors';

export type CashierConfirmSession = {
  user: Record<string, unknown>;
  token: string;
  loginAt?: string | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Prefill short User ID (1, 2, 3…) — usually the signed-in cashier. */
  defaultUserId?: string;
  onConfirmed: (session: CashierConfirmSession) => void;
};

export function CashierConfirmDialog({
  open,
  onOpenChange,
  defaultUserId = '',
  onConfirmed,
}: Props) {
  const [userId, setUserId] = useState(defaultUserId);
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const userIdRef = useRef<HTMLInputElement>(null);
  const pinRef = useRef<HTMLInputElement>(null);
  const resolvedUserIdRef = useRef('');
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (!open) return;
    setUserId(defaultUserId);
    setUsername('');
    setPin('');
    setError('');
    setLoading(false);
    setLookingUp(false);
    resolvedUserIdRef.current = '';
    const t = window.setTimeout(() => {
      if (defaultUserId.trim()) void lookup(defaultUserId.trim(), true);
      else userIdRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(t);
  }, [open, defaultUserId]);

  const lookup = async (raw: string, focusPin = false) => {
    const id = raw.trim();
    if (!id) {
      setUsername('');
      resolvedUserIdRef.current = '';
      setError('Enter User ID');
      return false;
    }
    setLookingUp(true);
    setError('');
    try {
      const data = await api.lookupCashier(id);
      setUserId(data.userId);
      setUsername(data.fullName || data.email);
      resolvedUserIdRef.current = data.userId;
      if (!data.billPinConfigured) {
        setError('Bill PIN not set — set it under Profile or Users');
      }
      if (focusPin) {
        window.setTimeout(() => pinRef.current?.focus(), 30);
      }
      return data.billPinConfigured;
    } catch (e: unknown) {
      setUsername('');
      resolvedUserIdRef.current = '';
      setError(getErrorMessage(e, 'User not found'));
      return false;
    } finally {
      setLookingUp(false);
    }
  };

  const submit = async () => {
    const id = resolvedUserIdRef.current || userId.trim();
    if (!id) {
      setError('Enter User ID');
      return;
    }
    if (!username || !resolvedUserIdRef.current) {
      const ok = await lookup(id, true);
      if (!ok) return;
    }
    if (pin.length < 4 || pin.length > 6) {
      setError('Enter 4–6 digit PIN');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await api.confirmCashier(resolvedUserIdRef.current || id, pin);
      onConfirmed({
        user: data.user,
        token: data.token,
        loginAt: data.loginAt,
      });
      setPin('');
      onOpenChange(false);
    } catch (e: unknown) {
      setError(getErrorMessage(e, 'Invalid User ID or PIN'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          window.setTimeout(() => {
            if (!openRef.current) {
              setPin('');
              setError('');
            }
          }, 220);
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-primary" />
            Confirm cashier
          </DialogTitle>
          <DialogDescription>
            Enter short User ID (1, 2, 3…) from Users page. Name loads, then bill PIN.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3 py-1">
          <div className="space-y-1.5">
            <Label htmlFor="cashier-confirm-userid">User ID</Label>
            <Input
              ref={userIdRef}
              id="cashier-confirm-userid"
              inputMode="numeric"
              autoComplete="off"
              value={userId}
              onChange={(e) => {
                setUserId(e.target.value.replace(/\D/g, '').slice(0, 4));
                setUsername('');
                resolvedUserIdRef.current = '';
              }}
              onBlur={() => {
                if (userId.trim() && !resolvedUserIdRef.current) void lookup(userId.trim());
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void lookup(userId.trim(), true);
                }
              }}
              placeholder="1"
              className="font-mono tracking-widest"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cashier-confirm-username">Username</Label>
            <Input
              id="cashier-confirm-username"
              readOnly
              tabIndex={-1}
              value={lookingUp ? 'Loading…' : username}
              placeholder="Loads after User ID"
              className="bg-muted"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cashier-confirm-pin">PIN</Label>
            <PasswordInput
              ref={pinRef}
              id="cashier-confirm-pin"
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
          </div>
          {error ? <p className="text-xs text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={loading} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={loading || lookingUp || !userId.trim() || pin.length < 4}
            onClick={() => void submit()}
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Confirm & save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
