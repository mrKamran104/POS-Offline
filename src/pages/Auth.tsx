import { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { useToast } from '@/hooks/use-toast';
import { Loader2, Shield } from 'lucide-react';
import { BrandHeader } from '@/components/BrandLogo';
import { DeveloperFooter } from '@/components/DeveloperFooter';
import { BRAND } from '@/lib/branding';
import { getDefaultRoute } from '@/lib/permissions';
import { z } from 'zod';

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const setupSchema = z.object({
  email: z.string().email('Please enter a valid email'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  fullName: z.string().min(1, 'Name is required').max(100),
});

function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-primary/10 via-background to-accent/10">
      <div className="flex-1 flex items-center justify-center p-4">
        {children}
      </div>
      <DeveloperFooter fixed={false} />
    </div>
  );
}

export default function Auth() {
  const { user, loading, signIn } = useAuth();
  const { toast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [adminExists, setAdminExists] = useState<boolean | null>(null);
  const [showSetup, setShowSetup] = useState(false);

  useEffect(() => {
    let cancelled = false;

    const checkAdmin = async () => {
      try {
        const data = await api.adminExists();
        if (!cancelled) setAdminExists(data.adminExists);
      } catch {
        if (!cancelled) setAdminExists(true);
      }
    };

    checkAdmin();

    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <AuthShell>
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </AuthShell>
    );
  }

  if (user) {
    return <Navigate to={getDefaultRoute(user.role, user.permissions)} replace />;
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    const validation = loginSchema.safeParse({ email, password });
    if (!validation.success) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: validation.error.errors[0].message,
      });
      return;
    }

    setIsSubmitting(true);
    const { error } = await signIn(email, password);
    setIsSubmitting(false);

    if (error) {
      toast({
        variant: 'destructive',
        title: 'Login Failed',
        description: error.message,
      });
    }
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();

    const validation = setupSchema.safeParse({ email, password, fullName });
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
      await api.register(email, password, fullName, 'admin');

      toast({
        title: 'Admin Created',
        description: 'You can now sign in with your credentials.',
      });

      setAdminExists(true);
      setShowSetup(false);
      setPassword('');
      setFullName('');
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'Failed to create admin';
      toast({
        variant: 'destructive',
        title: 'Setup Failed',
        description: message,
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (showSetup) {
    return (
      <AuthShell>
        <Card className="w-full max-w-md shadow-xl animate-fade-in">
          <CardHeader className="text-center space-y-4">
            <BrandHeader layout="wordmark" />
            <CardTitle className="text-2xl font-bold">Initial Setup</CardTitle>
            <CardDescription>Create the first admin account to get started.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSetup} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="fullName">Full Name</Label>
                <Input
                  id="fullName"
                  type="text"
                  placeholder="Admin User"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email</Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="admin@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                />
              </div>
              <Button type="submit" className="w-full" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Creating Admin...
                  </>
                ) : (
                  'Create Admin Account'
                )}
              </Button>
              <Button type="button" variant="ghost" className="w-full" onClick={() => setShowSetup(false)}>
                Back to Login
              </Button>
            </form>
          </CardContent>
        </Card>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <Card className="w-full max-w-md shadow-xl animate-fade-in">
        <CardHeader className="text-center space-y-4">
          <BrandHeader layout="wordmark" />
          <CardTitle className="text-2xl font-bold">{BRAND.name}</CardTitle>
          <CardDescription>Sign in to access your account</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                placeholder="admin@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
            </div>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Signing in...
                </>
              ) : (
                'Sign In'
              )}
            </Button>
          </form>

          {adminExists === false && (
            <div className="mt-6 pt-4 border-t border-border text-center">
              <p className="text-sm text-muted-foreground mb-3">No admin account found</p>
              <Button variant="outline" className="w-full" onClick={() => setShowSetup(true)}>
                <Shield className="w-4 h-4 mr-2" />
                Setup Admin Account
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </AuthShell>
  );
}
