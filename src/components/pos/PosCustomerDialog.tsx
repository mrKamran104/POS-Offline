import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Loader2 } from 'lucide-react';
import type { Customer } from '@/types/pos';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: 'create' | 'edit';
  initial?: Customer | null;
  /** Prefill create form from customer search box */
  prefillName?: string;
  prefillPhone?: string;
  saving?: boolean;
  /** One-time bill name — not stored in Customer Master */
  onUseOnce?: (data: { name: string; phone?: string }) => void;
  onSave: (data: {
    name: string;
    phone: string;
    email?: string;
    address?: string;
  }) => Promise<void>;
};

export function PosCustomerDialog({
  open,
  onOpenChange,
  mode,
  initial,
  prefillName = '',
  prefillPhone = '',
  saving,
  onUseOnce,
  onSave,
}: Props) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');

  useEffect(() => {
    if (!open) return;
    if (mode === 'edit' && initial) {
      setName(initial.name || '');
      setPhone(initial.phone || '');
      setEmail(initial.email || '');
      setAddress(initial.address || '');
    } else {
      setName(prefillName || '');
      setPhone(prefillPhone || '');
      setEmail('');
      setAddress('');
    }
  }, [open, mode, initial, prefillName, prefillPhone]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    const p = phone.trim();
    if (!n || !p) return;
    await onSave({
      name: n,
      phone: p,
      email: email.trim() || undefined,
      address: address.trim() || undefined,
    });
  };

  const handleUseOnce = () => {
    const n = name.trim();
    if (!n || !onUseOnce) return;
    onUseOnce({ name: n, phone: phone.trim() || undefined });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{mode === 'edit' ? 'Edit Customer' : 'New Customer'}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-3">
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Name *</Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Customer / shop name"
              className="h-9"
              autoFocus={mode === 'edit' || !prefillName}
              required
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs font-semibold">Phone *</Label>
            <Input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="03XX-XXXXXXX"
              className="h-9"
              autoFocus={mode === 'create' && !!prefillName && !prefillPhone}
              required
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Email</Label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-9"
                placeholder="optional"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Address</Label>
              <Input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="h-9"
                placeholder="optional"
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            {mode === 'create' && onUseOnce && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-8"
                disabled={saving || !name.trim()}
                onClick={handleUseOnce}
              >
                This bill only
              </Button>
            )}
            <Button
              type="submit"
              size="sm"
              className="h-8 font-bold"
              disabled={saving || !name.trim() || !phone.trim()}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
              {mode === 'edit' ? 'Update' : 'Save & Select'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
