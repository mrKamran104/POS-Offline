import { useState, useEffect, useMemo } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { useToast } from '@/hooks/use-toast';
import {
  CASHIER_DEFAULT_PERMISSIONS,
  PERMISSION_SECTIONS,
  resolvePermissions,
  type ActionId,
  type PageId,
  type UserPermissions,
} from '@/lib/permissions';
import { Plus, Trash2, Loader2, Shield, User, KeyRound, RotateCcw } from 'lucide-react';
import { z } from 'zod';
import { PageShell, PageScroll } from '@/components/PageShell';

const cashierSchema = z.object({
  email: z.string().email('Please enter a valid email'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  fullName: z.string().min(1, 'Name is required').max(100),
});

const ADMIN_ONLY_PAGES: PageId[] = ['users', 'templates', 'settings'];

interface AppUser {
  id: string;
  email: string;
  fullName: string | null;
  role: 'admin' | 'cashier';
  createdAt: string;
  permissions?: UserPermissions;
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

export default function Users() {
  const { isAdmin, user: currentUser } = useAuth();
  const { toast } = useToast();
  const [users, setUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');

  const [accessUser, setAccessUser] = useState<AppUser | null>(null);
  const [draftPages, setDraftPages] = useState<PageId[]>([]);
  const [draftActions, setDraftActions] = useState<ActionId[]>([]);
  const [savingAccess, setSavingAccess] = useState(false);

  const hasCashier = users.some((u) => u.role === 'cashier');
  const canAddCashier = users.length < 2 && !hasCashier;

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const data = await api.getUsers();
      setUsers(data);
    } catch (error) {
      console.error('Error fetching users:', error);
      toast({
        variant: 'destructive',
        title: 'Failed to load accounts',
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    }
    setLoading(false);
  };

  useEffect(() => {
    if (isAdmin) {
      fetchUsers();
    }
  }, [isAdmin]);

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

  if (!isAdmin) {
    return <Navigate to="/pos" replace />;
  }

  const resetForm = () => {
    setEmail('');
    setPassword('');
    setFullName('');
  };

  const openAccessEditor = (user: AppUser) => {
    const resolved = resolvePermissions('cashier', user.permissions);
    setAccessUser(user);
    setDraftPages([...resolved.pages]);
    setDraftActions([...resolved.actions]);
  };

  const closeAccessEditor = () => {
    setAccessUser(null);
    setDraftPages([]);
    setDraftActions([]);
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
      toast({ title: 'Access updated', description: `${accessUser.fullName || accessUser.email} permissions saved.` });
      closeAccessEditor();
      fetchUsers();
    } catch (error) {
      toast({
        variant: 'destructive',
        title: 'Failed to save access',
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    } finally {
      setSavingAccess(false);
    }
  };

  const handleAddCashier = async (e: React.FormEvent) => {
    e.preventDefault();

    const validation = cashierSchema.safeParse({ email, password, fullName });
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
      await api.register(email, password, fullName, 'cashier');
      setDialogOpen(false);
      resetForm();
      toast({
        title: 'Cashier Created',
        description: `${fullName} can now sign in. Configure access below.`,
      });
      fetchUsers();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to create cashier';
      toast({
        variant: 'destructive',
        title: 'Failed to Create Cashier',
        description: message,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteUser = async (userId: string, userName: string) => {
    if (userId === currentUser?.id) {
      toast({
        variant: 'destructive',
        title: 'Cannot Delete',
        description: 'You cannot delete your own account.',
      });
      return;
    }

    try {
      await api.deleteUser(userId);
      toast({
        title: 'User Deleted',
        description: `${userName} has been removed.`,
      });
      fetchUsers();
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to delete user';
      toast({
        variant: 'destructive',
        title: 'Delete Failed',
        description: message,
      });
    }
  };

  return (
    <PageShell fillViewport>
      <div className="mb-4 shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-4 md:mb-5">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-foreground">Shop Accounts</h1>
          <p className="text-muted-foreground mt-1">
            Manage admin & cashier accounts · configure page & action access ({users.length}/2)
          </p>
        </div>
        {canAddCashier && (
          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogTrigger asChild>
              <Button className="w-full sm:w-auto">
                <Plus className="w-4 h-4 mr-2" />
                Add Cashier
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add Cashier Account</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleAddCashier} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="fullName">Full Name</Label>
                  <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="newEmail">Email</Label>
                  <Input id="newEmail" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="newPassword">Password</Label>
                  <Input id="newPassword" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                </div>
                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    'Create Cashier'
                  )}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        )}
      </div>

      <PageScroll className="space-y-6 pb-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="w-5 h-5" />
            User accounts
          </CardTitle>
          <CardDescription>
            Admin has full access. Open <strong>Manage access</strong> on a cashier to control pages, create/delete actions, and profit visibility.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex justify-center py-8">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Access</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((user) => {
                  const summary = accessSummary.find((s) => s.id === user.id);
                  return (
                    <TableRow key={user.id}>
                      <TableCell className="font-medium">{user.fullName || '—'}</TableCell>
                      <TableCell>{user.email}</TableCell>
                      <TableCell>
                        <Badge variant={user.role === 'admin' ? 'default' : 'secondary'} className="gap-1 capitalize">
                          {user.role === 'admin' ? <Shield className="w-3 h-3" /> : <User className="w-3 h-3" />}
                          {user.role}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{summary?.count}</TableCell>
                      <TableCell>{new Date(user.createdAt).toLocaleDateString()}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {user.role === 'cashier' && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => openAccessEditor(user)}>
                                <KeyRound className="w-4 h-4 mr-1.5" />
                                Manage access
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => handleDeleteUser(user.id, user.fullName || user.email)}
                              >
                                <Trash2 className="w-4 h-4 text-destructive" />
                              </Button>
                            </>
                          )}
                          {user.role === 'admin' && (
                            <Badge variant="outline" className="font-normal">All permissions</Badge>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {users.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                      No users found. Complete admin setup on the login page.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
      </PageScroll>

      <Sheet open={!!accessUser} onOpenChange={(open) => !open && closeAccessEditor()}>
        <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
          <SheetHeader className="text-left pb-4">
            <SheetTitle>Manage access</SheetTitle>
            <SheetDescription>
              {accessUser?.fullName || accessUser?.email} — toggle pages and permissions. Changes apply on next sign-in for that user.
            </SheetDescription>
          </SheetHeader>

          <div className="space-y-6 pb-8">
            {EDITABLE_SECTIONS.map((section) => (
              <div key={section.id}>
                <div className="mb-3">
                  <h3 className="font-semibold text-sm">{section.title}</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">{section.description}</p>
                </div>
                <div className="space-y-2">
                  {section.items.map((item) => {
                    const isPage = section.id === 'pages';
                    const id = item.id as PageId & ActionId;
                    const enabled = isPage ? draftPages.includes(id as PageId) : draftActions.includes(id as ActionId);
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 bg-card"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{item.label}</p>
                          {item.hint && <p className="text-xs text-muted-foreground">{item.hint}</p>}
                        </div>
                        <Switch
                          checked={enabled}
                          onCheckedChange={(checked) =>
                            isPage ? togglePage(id as PageId, checked) : toggleAction(id as ActionId, checked)
                          }
                        />
                      </div>
                    );
                  })}
                </div>
                <Separator className="mt-6" />
              </div>
            ))}

            <div className="flex flex-col sm:flex-row gap-2 pt-2">
              <Button variant="outline" className="flex-1" onClick={resetAccessDefaults}>
                <RotateCcw className="w-4 h-4 mr-2" />
                Reset defaults
              </Button>
              <Button className="flex-1" onClick={handleSaveAccess} disabled={savingAccess}>
                {savingAccess ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Saving...
                  </>
                ) : (
                  'Save access'
                )}
              </Button>
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </PageShell>
  );
}
