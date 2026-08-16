import { useState, useEffect, type ReactNode } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { Save, Key, Loader2, User, Clock, LogIn, KeyRound } from 'lucide-react';
import { PageShell, PageScroll } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { useSessionClock } from '@/hooks/useSessionClock';
import { BRAND } from '@/lib/branding';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';

function Panel({
  title,
  headerRight,
  children,
  className,
}: {
  title: string;
  headerRight?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('rounded-md border border-border bg-card overflow-hidden', className)}>
      <div className="flex items-center justify-between gap-2 border-b border-primary/15 bg-primary/[0.06] px-3 py-1.5">
        <h2 className="text-xs font-bold uppercase tracking-wide text-primary">{title}</h2>
        {headerRight}
      </div>
      <div className="p-3">{children}</div>
    </div>
  );
}

function Field({
  label,
  children,
  hint,
  hintDanger,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
  hintDanger?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <Label className="text-xs font-semibold text-foreground/80">{label}</Label>
      {children}
      {hint ? (
        <p className={cn('text-[10px]', hintDanger ? 'text-destructive' : 'text-muted-foreground')}>
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export default function Profile() {
  const { user, role, loginAt, updateProfile, changePassword, refreshUser } = useAuth();
  const session = useSessionClock(loginAt);
  const { toast } = useToast();

  const [profileLoading, setProfileLoading] = useState(false);
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [billPinLoading, setBillPinLoading] = useState(false);
  const [profile, setProfile] = useState({
    fullName: '',
    email: '',
  });
  const [passwords, setPasswords] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [billPinForm, setBillPinForm] = useState({
    currentPassword: '',
    pin: '',
    confirmPin: '',
  });
  const [pinConfigured, setPinConfigured] = useState(Boolean(user?.billPinConfigured));

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    if (user) {
      setProfile({
        fullName: user.fullName || '',
        email: user.email || '',
      });
      if (user.billPinConfigured) setPinConfigured(true);
    }
  }, [user]);

  const handleProfileUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;

    const fullName = profile.fullName.trim();
    if (!fullName) {
      toast({ title: 'Full name is required', variant: 'destructive' });
      return;
    }

    setProfileLoading(true);
    const { error } = await updateProfile({ fullName });

    if (error) {
      toast({ title: error.message, variant: 'destructive' });
    } else {
      setProfile((prev) => ({ ...prev, fullName }));
      toast({ title: 'Profile updated successfully' });
    }
    setProfileLoading(false);
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();

    if (passwords.newPassword !== passwords.confirmPassword) {
      toast({ title: 'Passwords do not match', variant: 'destructive' });
      return;
    }

    if (passwords.newPassword.length < 6) {
      toast({ title: 'Password must be at least 6 characters', variant: 'destructive' });
      return;
    }

    setPasswordLoading(true);
    const { error } = await changePassword(passwords.currentPassword, passwords.newPassword);

    if (error) {
      toast({ title: error.message, variant: 'destructive' });
    } else {
      toast({ title: 'Password changed successfully' });
      setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
    }
    setPasswordLoading(false);
  };

  const handleBillPinChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!billPinForm.currentPassword.trim()) {
      toast({ title: 'Enter your login password', variant: 'destructive' });
      return;
    }
    if (billPinForm.pin !== billPinForm.confirmPin) {
      toast({ title: 'PINs do not match', variant: 'destructive' });
      return;
    }
    if (!/^\d{4,6}$/.test(billPinForm.pin)) {
      toast({ title: 'Bill PIN must be 4–6 digits', variant: 'destructive' });
      return;
    }
    setBillPinLoading(true);
    try {
      await api.updateUser(user.id, {
        billPin: billPinForm.pin,
        currentPassword: billPinForm.currentPassword,
      });
      toast({ title: 'Bill PIN saved' });
      setBillPinForm({ currentPassword: '', pin: '', confirmPin: '' });
      setPinConfigured(true);
      await refreshUser();
    } catch (error: unknown) {
      toast({
        title: getErrorMessage(error, 'Failed to save bill PIN'),
        variant: 'destructive',
      });
    } finally {
      setBillPinLoading(false);
    }
  };

  const initials = profile.fullName
    ? profile.fullName
        .split(' ')
        .map((n) => n[0])
        .join('')
        .toUpperCase()
    : profile.email?.[0]?.toUpperCase() || 'U';

  return (
    <PageShell fillViewport>
      <PageTitleBar
        title="My Profile"
        icon={User}
        subtitle={`Account, password & bill PIN — ${BRAND.name}`}
      />

      {session && (
        <div className="shrink-0 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-primary/20 bg-border/60">
          <div className="flex items-center gap-2.5 bg-card px-3 py-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <LogIn className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Login Time
              </p>
              <p className="truncate text-sm font-semibold tabular-nums">{session.loginDateLabel}</p>
            </div>
          </div>
          <div className="flex items-center gap-2.5 bg-card px-3 py-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Clock className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Session Time
              </p>
              <p className="truncate text-sm font-semibold tabular-nums">{session.elapsed}</p>
            </div>
          </div>
        </div>
      )}

      <PageScroll>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
          <Panel title="Profile information">
            <form onSubmit={handleProfileUpdate} className="space-y-3">
              <div className="flex items-center gap-3 rounded border border-border/70 bg-muted/30 px-3 py-2.5">
                <Avatar className="h-12 w-12 shrink-0">
                  <AvatarFallback className="text-sm bg-primary text-primary-foreground">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">{profile.fullName || 'No name set'}</p>
                  <p className="text-xs text-muted-foreground truncate">{profile.email}</p>
                  {role && (
                    <Badge
                      variant={role === 'admin' ? 'default' : 'secondary'}
                      className="mt-1 capitalize text-[11px]"
                    >
                      {role}
                    </Badge>
                  )}
                </div>
              </div>

              <Field label="Full name *" hint="Required — shown on bills and audit trail">
                <Input
                  id="fullName"
                  value={profile.fullName}
                  onChange={(e) => setProfile((prev) => ({ ...prev, fullName: e.target.value }))}
                  placeholder="Enter your full name"
                  className="h-8 text-sm"
                  required
                  minLength={1}
                  autoComplete="name"
                />
              </Field>

              <Field label="Email" hint="Email cannot be changed">
                <Input id="email" value={profile.email} disabled className="h-8 text-sm bg-muted" />
              </Field>

              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  size="sm"
                  className="h-8"
                  disabled={profileLoading || !profile.fullName.trim()}
                >
                  {profileLoading ? (
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  Save changes
                </Button>
              </div>
            </form>
          </Panel>

          <Panel title="Change password">
            <form onSubmit={handlePasswordChange} className="space-y-3">
              <Field label="Current password">
                <PasswordInput
                  id="currentPassword"
                  value={passwords.currentPassword}
                  onChange={(e) =>
                    setPasswords((prev) => ({ ...prev, currentPassword: e.target.value }))
                  }
                  placeholder="Enter current password"
                  className="h-8 text-sm"
                  autoComplete="current-password"
                  required
                />
              </Field>

              <Field label="New password" hint="At least 6 characters">
                <PasswordInput
                  id="newPassword"
                  value={passwords.newPassword}
                  onChange={(e) =>
                    setPasswords((prev) => ({ ...prev, newPassword: e.target.value }))
                  }
                  placeholder="New password"
                  className="h-8 text-sm"
                  autoComplete="new-password"
                  minLength={6}
                />
              </Field>

              <Field label="Confirm password">
                <PasswordInput
                  id="confirmPassword"
                  value={passwords.confirmPassword}
                  onChange={(e) =>
                    setPasswords((prev) => ({ ...prev, confirmPassword: e.target.value }))
                  }
                  placeholder="Confirm new password"
                  className="h-8 text-sm"
                  autoComplete="new-password"
                  minLength={6}
                />
              </Field>

              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  className="h-8"
                  disabled={passwordLoading || !passwords.newPassword}
                >
                  {passwordLoading ? (
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <Key className="w-3.5 h-3.5 mr-1.5" />
                  )}
                  Change password
                </Button>
              </div>
            </form>
          </Panel>

          <Panel
            title="Bill PIN"
            className="lg:col-span-2"
            headerRight={
              user?.userCode ? (
                <Badge
                  variant={pinConfigured ? 'secondary' : 'destructive'}
                  className="text-[10px] font-semibold"
                >
                  {pinConfigured ? 'PIN set' : 'PIN not set'}
                </Badge>
              ) : (
                <span className="text-[11px] text-muted-foreground">User ID is set on Users</span>
              )
            }
          >
            <form
              onSubmit={handleBillPinChange}
              className="flex flex-col gap-3 lg:flex-row lg:items-stretch lg:gap-4"
            >
              <div className="flex items-center gap-3 rounded-md border border-border/70 bg-muted/30 px-3 py-3 lg:w-[13.5rem] lg:shrink-0 lg:flex-col lg:justify-center lg:text-center">
                <div className="flex h-12 min-w-[3.25rem] items-center justify-center rounded-md bg-primary px-3 font-mono text-2xl font-bold tabular-nums text-primary-foreground lg:h-14 lg:min-w-[4rem] lg:text-[1.75rem]">
                  {user?.userCode || '—'}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold">User ID</p>
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    POS bills confirm with this ID + PIN
                  </p>
                </div>
              </div>

              <div className="min-w-0 flex-1 space-y-3">
                <Field
                  label="Login password *"
                  hint="Same as sign-in. Old PIN is not required."
                >
                  <PasswordInput
                    value={billPinForm.currentPassword}
                    onChange={(e) =>
                      setBillPinForm((prev) => ({ ...prev, currentPassword: e.target.value }))
                    }
                    placeholder="Login password"
                    className="h-8 text-sm"
                    autoComplete="current-password"
                    required
                  />
                </Field>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Field
                    label="New PIN *"
                    hint={
                      billPinForm.pin
                        ? billPinForm.pin.length < 4
                          ? `${billPinForm.pin.length}/6 — need 4–6 digits`
                          : `${billPinForm.pin.length}/6 digits`
                        : '4–6 digits'
                    }
                  >
                    <PasswordInput
                      inputMode="numeric"
                      maxLength={6}
                      value={billPinForm.pin}
                      onChange={(e) =>
                        setBillPinForm((prev) => ({
                          ...prev,
                          pin: e.target.value.replace(/\D/g, '').slice(0, 6),
                        }))
                      }
                      placeholder="••••"
                      className="h-8 text-sm font-mono tracking-[0.35em]"
                      autoComplete="off"
                      toggleLabel="Show PIN"
                      required
                    />
                  </Field>
                  <Field
                    label="Confirm PIN *"
                    hint={
                      billPinForm.confirmPin && billPinForm.pin !== billPinForm.confirmPin
                        ? 'PINs do not match'
                        : 'Re-enter PIN'
                    }
                    hintDanger={Boolean(
                      billPinForm.confirmPin && billPinForm.pin !== billPinForm.confirmPin
                    )}
                  >
                    <PasswordInput
                      inputMode="numeric"
                      maxLength={6}
                      value={billPinForm.confirmPin}
                      onChange={(e) =>
                        setBillPinForm((prev) => ({
                          ...prev,
                          confirmPin: e.target.value.replace(/\D/g, '').slice(0, 6),
                        }))
                      }
                      placeholder="••••"
                      className={cn(
                        'h-8 text-sm font-mono tracking-[0.35em]',
                        billPinForm.confirmPin &&
                          billPinForm.pin !== billPinForm.confirmPin &&
                          'border-destructive'
                      )}
                      autoComplete="off"
                      toggleLabel="Show PIN"
                      required
                    />
                  </Field>
                </div>

                <div className="flex justify-end pt-1">
                  <Button
                    type="submit"
                    size="sm"
                    className="h-8"
                    disabled={
                      billPinLoading ||
                      !billPinForm.currentPassword.trim() ||
                      billPinForm.pin.length < 4 ||
                      billPinForm.pin !== billPinForm.confirmPin
                    }
                  >
                    {billPinLoading ? (
                      <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    ) : (
                      <KeyRound className="w-3.5 h-3.5 mr-1.5" />
                    )}
                    Save PIN
                  </Button>
                </div>
              </div>
            </form>
          </Panel>
        </div>
      </PageScroll>
    </PageShell>
  );
}
