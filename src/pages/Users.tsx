import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { useConfirmTarget } from '@/hooks/useConfirmTarget';
import {
  CASHIER_DEFAULT_PERMISSIONS,
  PERMISSION_SECTIONS,
  PERMISSION_ACTION_MODULES,
  resolvePermissions,
  type ActionId,
  type PageId,
  type UserPermissions,
} from '@/lib/permissions';
import { Plus, Trash2, Loader2, Shield, User, KeyRound, RotateCcw, RefreshCw, Lock } from 'lucide-react';
import { z } from 'zod';
import { PageShell } from '@/components/PageShell';
import { PageTitleBar } from '@/components/PageTitleBar';
import { ListEmptyRow, ListErrorBanner, ListLoadingOverlay } from '@/components/list';
import { useShopLocale } from '@/hooks/useShopLocale';
import { cn } from '@/lib/utils';
import { getErrorMessage } from '@/lib/errors';

const cashierSchema = z.object({
  email: z.string().email('Please enter a valid email'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  fullName: z.string().min(1, 'Name is required').max(100),
  userCode: z.string().regex(/^[1-9]\d{0,3}$/, 'User ID must be 1–9999'),
  billPin: z
    .string()
    .regex(/^\d{4,6}$/, 'Bill PIN must be 4–6 digits'),
});

const ADMIN_ONLY_PAGES: PageId[] = ['users', 'templates', 'settings'];

interface AppUser {
  id: string;
  email: string;
  fullName: string | null;
  role: 'admin' | 'cashier';
  createdAt: string;
  permissions?: UserPermissions;
  billPinConfigured?: boolean;
  userCode?: string | null;
}

const EDITABLE_SECTIONS = PERMISSION_SECTIONS.map((section) => ({
  ...section,
  items: section.items.filter((item) => {
    if (section.id === 'pages') {
      return !ADMIN_ONLY_PAGES.includes(item.id as PageId);
    }
    return true;
  }),
}));

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-1 min-w-0', className)}>
      <Label className="text-xs font-semibold text-foreground/80">{label}</Label>
      {children}
    </div>
  );
}

function sameIds(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  const left = [...a].sort();
  const right = [...b].sort();
  return left.every((id, i) => id === right[i]);
}

export default function Users() {
  const { isAdmin, user: currentUser, refreshUser } = useAuth();
  const { formatDate } = useShopLocale();
  const { toast } = useToast();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [userCode, setUserCode] = useState('');
  const [billPin, setBillPin] = useState('');

  const {
    target: pinUser,
    open: pinOpen,
    ask: askPinUser,
    close: closePinDialog,
    onOpenChange: onPinOpenChange,
  } = useConfirmTarget<AppUser>();
  const pinOpenRef = useRef(false);
  const [pinUserCode, setPinUserCode] = useState('');
  const [pinValue, setPinValue] = useState('');
  const [savingPin, setSavingPin] = useState(false);

  const {
    target: accessUser,
    open: accessOpen,
    ask: askAccessUser,
    close: closeAccessSheet,
    onOpenChange: onAccessOpenChange,
  } = useConfirmTarget<AppUser>();
  const accessOpenRef = useRef(false);
  const [draftPages, setDraftPages] = useState<PageId[]>([]);
  const [draftActions, setDraftActions] = useState<ActionId[]>([]);
  const [savedPages, setSavedPages] = useState<PageId[]>([]);
  const [savedActions, setSavedActions] = useState<ActionId[]>([]);
  const [savingAccess, setSavingAccess] = useState(false);
  const [discardAccessOpen, setDiscardAccessOpen] = useState(false);
  const {
    target: deleteTarget,
    open: deleteOpen,
    ask: askDelete,
    close: closeDeleteDialog,
    onOpenChange: onDeleteOpenChange,
  } = useConfirmTarget<AppUser>();
  const [deleting, setDeleting] = useState(false);
  const {
    target: passwordUser,
    open: passwordOpen,
    ask: askPasswordUser,
    close: closePasswordDialog,
    onOpenChange: onPasswordOpenChange,
  } = useConfirmTarget<AppUser>();
  const passwordOpenRef = useRef(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  pinOpenRef.current = pinOpen;
  accessOpenRef.current = accessOpen;
  passwordOpenRef.current = passwordOpen;

  const MAX_USERS = 5;
  const MAX_CASHIERS = 4;
  const cashierCount = users.filter((u) => u.role === 'cashier').length;
  const canAddCashier = users.length < MAX_USERS && cashierCount < MAX_CASHIERS;

  const requestIdRef = useRef(0);
  const dialogOpenRef = useRef(false);

  const fetchUsers = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    try {
      const data = (await api.getUsers()) as AppUser[];
      if (requestIdRef.current !== requestId) return;
      setListError('');
      setUsers(Array.isArray(data) ? data : []);
    } catch (error) {
      if (requestIdRef.current !== requestId) return;
      setListError(getErrorMessage(error, 'Failed to load accounts'));
    } finally {
      if (requestIdRef.current === requestId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) {
      fetchUsers();
    }
  }, [isAdmin, fetchUsers]);

  const nextUserCode = useMemo(() => {
    let max = 0;
    for (const u of users) {
      const n = Number.parseInt(String(u.userCode || ''), 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
    return String(max + 1);
  }, [users]);

  const accessSummary = useMemo(() => {
    return users.map((user) => {
      if (user.role === 'admin') return { id: user.id, count: 'Full access' };
      const resolved = resolvePermissions('cashier', user.permissions);
      return {
        id: user.id,
        count: `${resolved.pages.length} pages · ${resolved.actions.length} actions`,
      };
    });
  }, [users]);

  const summary = useMemo(() => {
    const admins = users.filter((u) => u.role === 'admin').length;
    const cashiers = users.filter((u) => u.role === 'cashier').length;
    return { total: users.length, admins, cashiers, slots: MAX_USERS - users.length };
  }, [users]);

  if (!isAdmin) {
    return <Navigate to="/pos" replace />;
  }

  const accessDirty = Boolean(
    accessUser &&
      (!sameIds(draftPages, savedPages) || !sameIds(draftActions, savedActions))
  );

  const resetForm = () => {
    setEmail('');
    setPassword('');
    setFullName('');
    setUserCode('');
    setBillPin('');
  };

  const openAddCashier = (open: boolean) => {
    dialogOpenRef.current = open;
    setDialogOpen(open);
    if (open) {
      resetForm();
      setUserCode(nextUserCode);
    } else {
      // Clear after exit animation so typed fields don't flash empty while closing.
      window.setTimeout(() => {
        if (!dialogOpenRef.current) resetForm();
      }, 220);
    }
  };

  const openAccessEditor = (user: AppUser) => {
    const resolved = resolvePermissions('cashier', user.permissions);
    askAccessUser(user);
    setDraftPages([...resolved.pages]);
    setDraftActions([...resolved.actions]);
    setSavedPages([...resolved.pages]);
    setSavedActions([...resolved.actions]);
    setDiscardAccessOpen(false);
  };

  const closeAccessEditor = (force = false) => {
    if (!force && accessDirty) {
      setDiscardAccessOpen(true);
      return;
    }
    setDiscardAccessOpen(false);
    closeAccessSheet();
    window.setTimeout(() => {
      if (!accessOpenRef.current) {
        setDraftPages([]);
        setDraftActions([]);
        setSavedPages([]);
        setSavedActions([]);
      }
    }, 220);
  };

  const togglePage = (page: PageId, enabled: boolean) => {
    setDraftPages((prev) =>
      enabled ? [...new Set([...prev, page])] : prev.filter((p) => p !== page)
    );
  };

  const toggleAction = (action: ActionId, enabled: boolean) => {
    setDraftActions((prev) =>
      enabled ? [...new Set([...prev, action])] : prev.filter((a) => a !== action)
    );
  };

  const resetAccessDefaults = () => {
    setDraftPages([...CASHIER_DEFAULT_PERMISSIONS.pages]);
    setDraftActions([...CASHIER_DEFAULT_PERMISSIONS.actions]);
  };

  const handleSaveAccess = async () => {
    if (!accessUser) return;

    if (!draftPages.includes('pos') && !draftPages.includes('profile')) {
      toast({
        variant: 'destructive',
        title: 'Invalid access',
        description: 'Cashier must have at least POS or Profile access.',
      });
      return;
    }

    setSavingAccess(true);
    try {
      await api.updateUserPermissions(accessUser.id, {
        pages: draftPages,
        actions: draftActions,
      });
      toast({
        title: 'Access updated',
        description: `${accessUser.fullName || accessUser.email} must sign in again for new access.`,
      });
      closeAccessEditor(true);
      void fetchUsers();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Failed to save access',
        description: getErrorMessage(error),
      });
    } finally {
      setSavingAccess(false);
    }
  };

  const handleAddCashier = async (e: React.FormEvent) => {
    e.preventDefault();

    const validation = cashierSchema.safeParse({ email, password, fullName, userCode, billPin });
    if (!validation.success) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: validation.error.errors[0].message,
      });
      return;
    }

    setIsSubmitting(true);

    try {
      await api.register(email, password, fullName, 'cashier', billPin, userCode);
      dialogOpenRef.current = false;
      setDialogOpen(false);
      window.setTimeout(() => {
        if (!dialogOpenRef.current) resetForm();
      }, 220);
      toast({
        title: 'Cashier Created',
        description: `${fullName} can now sign in. Configure access below.`,
      });
      fetchUsers();
    } catch (error: unknown) {
      const message = getErrorMessage(error, 'Failed to create cashier');
      toast({
        variant: 'destructive',
        title: 'Failed to Create Cashier',
        description: message,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSaveBillPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinUser) return;
    if (!/^[1-9]\d{0,3}$/.test(pinUserCode)) {
      toast({
        variant: 'destructive',
        title: 'Invalid User ID',
        description: 'User ID must be a number from 1 to 9999',
      });
      return;
    }
    if (pinValue && !/^\d{4,6}$/.test(pinValue)) {
      toast({
        variant: 'destructive',
        title: 'Invalid PIN',
        description: 'Bill PIN must be 4–6 digits',
      });
      return;
    }
    if (!pinValue && pinUserCode === String(pinUser.userCode || '')) {
      toast({
        variant: 'destructive',
        title: 'Nothing to save',
        description: 'Change User ID and/or enter a new Bill PIN.',
      });
      return;
    }
    setSavingPin(true);
    try {
      await api.updateUser(pinUser.id, {
        userCode: pinUserCode,
        ...(pinValue ? { billPin: pinValue } : {}),
      });
      if (currentUser?.id === pinUser.id) {
        await refreshUser();
      }
      toast({
        title: 'Saved',
        description: `${pinUser.fullName || pinUser.email}: User ID ${pinUserCode}${
          pinValue ? ' · Bill PIN updated' : ''
        }`,
      });
      closePinDialog();
      window.setTimeout(() => {
        if (!pinOpenRef.current) {
          setPinUserCode('');
          setPinValue('');
        }
      }, 220);
      fetchUsers();
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Failed to save',
        description: getErrorMessage(error),
      });
    } finally {
      setSavingPin(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteTarget) return;
    if (deleteTarget.id === currentUser?.id) {
      toast({
        variant: 'destructive',
        title: 'Cannot Delete',
        description: 'You cannot delete your own account.',
      });
      closeDeleteDialog();
      return;
    }

    setDeleting(true);
    try {
      await api.deleteUser(deleteTarget.id);
      toast({
        title: 'User Deleted',
        description: `${deleteTarget.fullName || deleteTarget.email} has been removed.`,
      });
      closeDeleteDialog();
      await fetchUsers();
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: getErrorMessage(error, 'Failed to delete user'),
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordUser) return;
    if (newPassword.length < 6) {
      toast({
        variant: 'destructive',
        title: 'Invalid password',
        description: 'Password must be at least 6 characters.',
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      toast({
        variant: 'destructive',
        title: 'Passwords do not match',
        description: 'Re-enter the same password in both fields.',
      });
      return;
    }
    setSavingPassword(true);
    try {
      await api.resetUserPassword(passwordUser.id, newPassword);
      toast({
        title: 'Password reset',
        description: `${passwordUser.fullName || passwordUser.email} must sign in again.`,
      });
      closePasswordDialog();
      window.setTimeout(() => {
        if (!passwordOpenRef.current) {
          setNewPassword('');
          setConfirmPassword('');
        }
      }, 220);
    } catch (error: unknown) {
      toast({
        variant: 'destructive',
        title: 'Failed to reset password',
        description: getErrorMessage(error),
      });
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <PageShell fillViewport className="flex flex-col gap-2 min-h-0">
      <PageTitleBar
        title="Users"
        icon={Shield}
        subtitle="Assign short User ID (1, 2, 3…) + Bill PIN for shared-counter sales"
        actions={
          <>
            <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => void fetchUsers()}>
              <RefreshCw className="h-3.5 w-3.5 mr-1" />
              Refresh
            </Button>
            {canAddCashier ? (
            <Dialog
              open={dialogOpen}
              onOpenChange={openAddCashier}
            >
              <DialogTrigger asChild>
                <Button size="sm" className="h-8">
                  <Plus className="h-3.5 w-3.5 mr-1" />
                  Add Cashier
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle className="text-base">Add Cashier Account</DialogTitle>
                </DialogHeader>
                <form onSubmit={handleAddCashier} className="space-y-3">
                  <Field label="Full Name">
                    <Input
                      id="fullName"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="h-9"
                      required
                    />
                  </Field>
                  <Field label="User ID">
                    <Input
                      id="newUserCode"
                      inputMode="numeric"
                      maxLength={4}
                      value={userCode}
                      onChange={(e) => setUserCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      className="h-9 font-mono tracking-widest"
                      placeholder={nextUserCode}
                      required
                    />
                  </Field>
                  <Field label="Login email">
                    <Input
                      id="newEmail"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="h-9"
                      placeholder="cashier@shop.com"
                      required
                    />
                  </Field>
                  <Field label="Password">
                    <PasswordInput
                      id="newPassword"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-9"
                      autoComplete="new-password"
                      required
                    />
                  </Field>
                  <Field label="Bill PIN">
                    <PasswordInput
                      id="newBillPin"
                      inputMode="numeric"
                      maxLength={6}
                      value={billPin}
                      onChange={(e) => setBillPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      className="h-9 font-mono tracking-widest"
                      autoComplete="off"
                      placeholder="4–6 digits for bill confirm"
                      toggleLabel="Show PIN"
                      required
                    />
                  </Field>
                  <Button type="submit" className="w-full h-9" disabled={isSubmitting}>
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Creating…
                      </>
                    ) : (
                      'Create Cashier'
                    )}
                  </Button>
                </form>
              </DialogContent>
            </Dialog>
          ) : (
            <Badge variant="secondary" className="font-normal">
              {cashierCount >= MAX_CASHIERS
                ? `Cashier limit (${MAX_CASHIERS})`
                : `Account limit (${MAX_USERS})`}
            </Badge>
          )}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 shrink-0">
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Accounts</p>
          <p className="text-lg font-bold tabular-nums">
            {summary.total}
            <span className="text-xs font-normal text-muted-foreground"> / {MAX_USERS}</span>
          </p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Admin</p>
          <p className="text-lg font-bold tabular-nums">{summary.admins}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Cashier</p>
          <p className="text-lg font-bold tabular-nums">{summary.cashiers}</p>
        </div>
        <div className="rounded border bg-muted/30 px-3 py-2">
          <p className="text-[10px] uppercase text-muted-foreground">Open slots</p>
          <p className="text-lg font-bold tabular-nums text-primary">{Math.max(0, summary.slots)}</p>
        </div>
      </div>

      {listError ? <ListErrorBanner message={listError} onRetry={() => void fetchUsers()} /> : null}

      <div className="flex min-h-0 flex-1 flex-col rounded-md border bg-card overflow-hidden">
        <div className="flex items-center justify-between border-b bg-muted/50 px-3 py-1.5">
          <span className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            User accounts
          </span>
          <span className="text-[11px] text-muted-foreground">
            POS confirm uses User ID + Bill PIN · login still uses email + password
          </span>
        </div>

        <div className="app-h-scroll relative min-h-0 flex-1">
          {loading && <ListLoadingOverlay />}
          <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="h-8 text-xs">Name</TableHead>
                  <TableHead className="h-8 text-xs">User ID</TableHead>
                  <TableHead className="h-8 text-xs">Login email</TableHead>
                  <TableHead className="h-8 text-xs">Role</TableHead>
                  <TableHead className="h-8 text-xs">Bill PIN</TableHead>
                  <TableHead className="h-8 text-xs">Access</TableHead>
                  <TableHead className="h-8 text-xs">Joined</TableHead>
                  <TableHead className="h-8 text-xs text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!users.length && !loading ? (
                  <ListEmptyRow colSpan={8} message="No users found. Complete admin setup on the login page." />
                ) : (
                users.map((user) => {
                  const summaryRow = accessSummary.find((s) => s.id === user.id);
                  return (
                    <TableRow key={user.id} className="text-sm">
                      <TableCell className="py-2 font-medium">{user.fullName || '—'}</TableCell>
                      <TableCell className="py-2 font-mono text-sm font-semibold tabular-nums">
                        {user.userCode || '—'}
                      </TableCell>
                      <TableCell className="py-2 text-xs text-muted-foreground">{user.email}</TableCell>
                      <TableCell className="py-2">
                        <Badge
                          variant={user.role === 'admin' ? 'default' : 'secondary'}
                          className="gap-1 capitalize text-[11px]"
                        >
                          {user.role === 'admin' ? (
                            <Shield className="w-3 h-3" />
                          ) : (
                            <User className="w-3 h-3" />
                          )}
                          {user.role}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-2">
                        <Badge
                          variant={user.billPinConfigured ? 'secondary' : 'destructive'}
                          className="font-normal text-[11px]"
                        >
                          {user.billPinConfigured ? 'Set' : 'Not set'}
                        </Badge>
                      </TableCell>
                      <TableCell className="py-2 text-xs text-muted-foreground">
                        {summaryRow?.count}
                      </TableCell>
                      <TableCell className="py-2 text-xs tabular-nums">
                        {formatDate(user.createdAt, 'datetime')}
                      </TableCell>
                      <TableCell className="py-2 text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs"
                            onClick={() => {
                              askPinUser(user);
                              setPinUserCode(String(user.userCode || nextUserCode));
                              setPinValue('');
                            }}
                          >
                            <KeyRound className="w-3.5 h-3.5 mr-1" />
                            ID / PIN
                          </Button>
                          {user.role === 'cashier' && (
                            <>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                onClick={() => {
                                  askPasswordUser(user);
                                  setNewPassword('');
                                  setConfirmPassword('');
                                }}
                              >
                                <Lock className="w-3.5 h-3.5 mr-1" />
                                Password
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                onClick={() => openAccessEditor(user)}
                              >
                                Access
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => askDelete(user)}
                                aria-label="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-destructive" />
                              </Button>
                            </>
                          )}
                          {user.role === 'admin' && user.id === currentUser?.id ? (
                            <Badge variant="outline" className="font-normal text-[11px]">
                              You
                            </Badge>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
                )}
              </TableBody>
            </Table>
        </div>
      </div>

      <Sheet
        open={accessOpen}
        onOpenChange={(open) => {
          if (!open) closeAccessEditor();
          else onAccessOpenChange(true);
        }}
      >
        <SheetContent className="w-full sm:max-w-lg overflow-y-auto p-0">
          <div className="border-b border-primary/15 bg-primary/[0.06] px-4 py-3">
            <SheetHeader className="text-left space-y-1">
              <SheetTitle className="text-base">Manage access</SheetTitle>
              <SheetDescription className="text-xs">
                {accessUser?.fullName || accessUser?.email} — toggles apply on next sign-in
              </SheetDescription>
            </SheetHeader>
          </div>

          <div className="space-y-4 p-4 pb-8">
            {EDITABLE_SECTIONS.map((section) => (
              <div key={section.id} className="rounded-md border border-border overflow-hidden">
                <div className="border-b bg-muted/50 px-3 py-1.5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
                    {section.title}
                  </h3>
                  <p className="text-[10px] text-muted-foreground mt-0.5">{section.description}</p>
                </div>
                <div className="divide-y divide-border/70">
                  {section.id === 'actions'
                    ? PERMISSION_ACTION_MODULES.map((mod) => (
                        <div key={mod.module}>
                          <div className="border-b bg-muted/30 px-3 py-1.5 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                            {mod.module}
                          </div>
                          {mod.ids.map((actionId) => {
                            const item = section.items.find((i) => i.id === actionId);
                            if (!item) return null;
                            const enabled = draftActions.includes(actionId);
                            return (
                              <label
                                key={item.id}
                                className="flex items-center justify-between gap-3 px-3 py-2 cursor-pointer hover:bg-primary/[0.04]"
                              >
                                <span className="min-w-0">
                                  <span className="text-xs font-medium block">{item.label}</span>
                                  {item.hint ? (
                                    <span className="text-[10px] text-muted-foreground">{item.hint}</span>
                                  ) : null}
                                </span>
                                <Switch
                                  checked={enabled}
                                  onCheckedChange={(checked) => toggleAction(actionId, checked)}
                                />
                              </label>
                            );
                          })}
                        </div>
                      ))
                    : section.items.map((item) => {
                    const isPage = section.id === 'pages';
                    const id = item.id as PageId & ActionId;
                    const enabled = isPage
                      ? draftPages.includes(id as PageId)
                      : draftActions.includes(id as ActionId);
                    return (
                      <label
                        key={item.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 cursor-pointer hover:bg-primary/[0.04]"
                      >
                        <span className="min-w-0">
                          <span className="text-xs font-medium block">{item.label}</span>
                          {item.hint ? (
                            <span className="text-[10px] text-muted-foreground">{item.hint}</span>
                          ) : null}
                        </span>
                        <Switch
                          checked={enabled}
                          onCheckedChange={(checked) =>
                            isPage
                              ? togglePage(id as PageId, checked)
                              : toggleAction(id as ActionId, checked)
                          }
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <Button variant="outline" size="sm" className="flex-1 h-9" onClick={resetAccessDefaults}>
                <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
                Reset defaults
              </Button>
              <Button size="sm" className="flex-1 h-9" onClick={handleSaveAccess} disabled={savingAccess}>
                {savingAccess ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    Saving…
                  </>
                ) : (
                  'Save access'
                )}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <Dialog
        open={pinOpen}
        onOpenChange={(open) => {
          if (!open) {
            closePinDialog();
            window.setTimeout(() => {
              if (!pinOpenRef.current) {
                setPinUserCode('');
                setPinValue('');
              }
            }, 220);
          } else {
            onPinOpenChange(true);
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base">
              User ID & PIN — {pinUser?.fullName || pinUser?.email}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveBillPin} className="space-y-3">
            <Field label="User ID (short number)">
              <Input
                inputMode="numeric"
                maxLength={4}
                value={pinUserCode}
                onChange={(e) => setPinUserCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="h-9 font-mono tracking-widest"
                placeholder="1"
                required
              />
            </Field>
            <Field label="Bill PIN (leave blank to keep current)">
              <PasswordInput
                inputMode="numeric"
                maxLength={6}
                value={pinValue}
                onChange={(e) => setPinValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="h-9 font-mono tracking-widest"
                autoComplete="off"
                placeholder={pinUser?.billPinConfigured ? '••••' : '4–6 digits'}
                toggleLabel="Show PIN"
              />
            </Field>
            <Button
              type="submit"
              className="w-full h-9"
              disabled={
                savingPin ||
                !/^[1-9]\d{0,3}$/.test(pinUserCode) ||
                (!pinValue && pinUserCode === String(pinUser?.userCode || ''))
              }
            >
              {savingPin ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Saving…
                </>
              ) : (
                'Save'
              )}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={passwordOpen}
        onOpenChange={(open) => {
          if (!open) {
            closePasswordDialog();
            window.setTimeout(() => {
              if (!passwordOpenRef.current) {
                setNewPassword('');
                setConfirmPassword('');
              }
            }, 220);
          } else {
            onPasswordOpenChange(true);
          }
        }}
      >
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-base">
              Reset password — {passwordUser?.fullName || passwordUser?.email}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleResetPassword} className="space-y-3">
            <Field label="New login password">
              <PasswordInput
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="h-9"
                autoComplete="new-password"
                placeholder="At least 6 characters"
                required
              />
            </Field>
            <Field label="Confirm password">
              <PasswordInput
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="h-9"
                autoComplete="new-password"
                required
              />
            </Field>
            <p className="text-[11px] text-muted-foreground">
              Their other sessions will be signed out.
            </p>
            <Button
              type="submit"
              className="w-full h-9"
              disabled={savingPassword || newPassword.length < 6 || newPassword !== confirmPassword}
            >
              {savingPassword ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Saving…
                </>
              ) : (
                'Reset password'
              )}
            </Button>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteOpen}
        onOpenChange={(open) => {
          if (!open && deleting) return;
          onDeleteOpenChange(open);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete cashier?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete <strong>{deleteTarget?.fullName || deleteTarget?.email}</strong>
              {deleteTarget?.userCode ? ` (User ID ${deleteTarget.userCode})` : ''}? They will not
              be able to sign in.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                void handleDeleteUser();
              }}
              disabled={deleting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={discardAccessOpen} onOpenChange={setDiscardAccessOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Discard access changes?</AlertDialogTitle>
            <AlertDialogDescription>
              Unsaved page and action toggles will be lost.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep editing</AlertDialogCancel>
            <AlertDialogAction onClick={() => closeAccessEditor(true)}>Discard</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}
