import { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PasswordInput } from '@/components/ui/password-input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { Loader2, Shield, Lock } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { DeveloperFooter } from '@/components/DeveloperFooter';
import { BRAND } from '@/lib/branding';
import { getDefaultRoute } from '@/lib/permissions';
import { notifyError } from '@/lib/notifyError';
import { DEFAULT_CURRENCY, DEFAULT_TIMEZONE } from '@/lib/shopLocale';
import { normalizeShopType, type ShopType } from '@/lib/shopType';
import { resolveBuildEdition } from '@/lib/branding';
import { useEditionBrand } from '@/hooks/useEditionBrand';
import { useShopBrand } from '@/contexts/ShopBrandContext';
import { clampText } from '@/lib/fieldLimits';
import { z } from 'zod';
import { cn } from '@/lib/utils';

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const setupSchema = z.object({
  email: z.string().trim().email('Please enter a valid email'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  fullName: z.string().trim().min(1, 'Name is required').max(100),
});

function FormRow({
  label,
  htmlFor,
  children,
  align = 'center',
  required = false,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
  align?: 'center' | 'start';
  required?: boolean;
}) {
  return (
    <div
      className={cn(
        'grid grid-cols-1 gap-1.5 sm:grid-cols-[120px_1fr] sm:gap-2',
        align === 'start' ? 'sm:items-start' : 'items-center'
      )}
    >
      <Label
        htmlFor={htmlFor}
        className={cn(
          'text-left text-xs font-semibold text-foreground/85 sm:text-right',
          align === 'start' && 'sm:pt-2'
        )}
      >
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </Label>
      {children}
    </div>
  );
}

function LoginWindow({
  title,
  children,
  footer,
  statusLeft = 'Ready',
  brandName = BRAND.name,
  brandTagline = BRAND.tagline,
  brandEdition,
}: {
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  statusLeft?: string;
  brandName?: string;
  brandTagline?: string;
  brandEdition?: ShopType | string;
}) {
  return (
    <div className="w-full max-w-[min(440px,100%)] overflow-hidden rounded-md border border-primary/30 bg-card shadow-2xl shadow-primary/10">
      {/* Classic teal title bar */}
      <div className="flex items-center gap-2 bg-gradient-to-r from-primary via-primary to-primary/90 px-2.5 py-1.5 text-primary-foreground select-none">
        <Lock className="h-3.5 w-3.5 shrink-0 opacity-90" />
        <span className="flex-1 text-sm font-bold truncate">{title}</span>
        <span className="hidden sm:inline text-[10px] font-semibold uppercase tracking-wider opacity-75">
          {brandName}
        </span>
        <div className="flex items-center gap-0.5 ml-1" aria-hidden>
          <span className="h-3.5 w-3.5 rounded-[2px] border border-white/35 bg-white/10" />
          <span className="h-3.5 w-3.5 rounded-[2px] border border-white/35 bg-white/10" />
          <span className="h-3.5 w-3.5 rounded-[2px] border border-white/50 bg-white/20" />
        </div>
      </div>

      {/* Brand strip */}
      <div className="flex items-center gap-3 border-b border-primary/10 bg-primary/[0.05] px-4 py-3">
        <BrandLogo variant="mark" edition={brandEdition} className="h-10 w-10 shrink-0" />
        <div className="min-w-0">
          <p className="text-lg font-bold tracking-tight text-primary leading-snug">
            {brandName}
          </p>
          <p className="mt-0.5 pb-0.5 text-[11px] text-muted-foreground leading-snug">{brandTagline}</p>
        </div>
      </div>

      <div className="px-4 py-4">{children}</div>

      {footer && (
        <div className="border-t border-border bg-muted/35 px-4 py-2.5">{footer}</div>
      )}

      <div className="flex items-center justify-between border-t border-primary/15 bg-primary/[0.06] px-3 py-1 text-[10px] text-muted-foreground">
        <span className="font-semibold text-primary">{statusLeft}</span>
        <span>Enter = Continue</span>
      </div>
    </div>
  );
}

function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={cn(
        'flex min-h-dvh flex-col overflow-x-hidden',
        'bg-[radial-gradient(ellipse_at_top,_hsl(var(--primary)/0.14),_transparent_55%),linear-gradient(180deg,hsl(var(--background)),hsl(210_40%_96%))]'
      )}
    >
      <div className="flex flex-1 items-center justify-center p-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:p-4">
        {children}
      </div>
      <DeveloperFooter fixed={false} />
    </div>
  );
}

export default function Auth() {
  const { user, loading, signIn, acceptSession } = useAuth();
  const { toast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [shopType, setShopType] = useState<ShopType>(() => normalizeShopType(resolveBuildEdition()));
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [adminExists, setAdminExists] = useState<boolean | null>(null);
  const [showSetup, setShowSetup] = useState(false);
  const editionBrand = useEditionBrand();
  const shopBrand = useShopBrand();

  useEffect(() => {
    let cancelled = false;

    const checkAdmin = async () => {
      try {
        const data = await api.adminExists();
        if (cancelled) return;
        setAdminExists(data.adminExists);
        if (data.shopType) {
          setShopType(normalizeShopType(data.shopType));
        } else if (data.shopTypeMode) {
          setShopType(normalizeShopType(data.shopTypeMode));
        }
      } catch {
        // Don't offer first-time setup when the probe fails (admin may already exist).
        if (!cancelled) setAdminExists(null);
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
      notifyError(error, 'Login Failed', 'Invalid email or password');
    }
  };

  const openSetup = () => {
    setShowSetup(true);
  };

  const closeSetup = () => {
    setShowSetup(false);
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();

    const validation = setupSchema.safeParse({
      email,
      password,
      fullName,
    });
    if (!validation.success) {
      toast({
        variant: 'destructive',
        title: 'Validation Error',
        description: validation.error.errors[0].message,
      });
      return;
    }

    const values = validation.data;
    const shop = shopBrand.shop;
    setIsSubmitting(true);
    try {
      const data = await api.setup({
        email: values.email,
        password: values.password,
        fullName: values.fullName,
        companyName: clampText('companyName', shop?.name || editionBrand.name),
        phone: clampText('phone', shop?.phone || ''),
        address: clampText('address', shop?.address || ''),
        shopEmail: clampText('email', shop?.email || ''),
        currencySymbol: DEFAULT_CURRENCY,
        timezone: DEFAULT_TIMEZONE,
        shopType,
      });

      const session = acceptSession({
        user: data.user,
        token: data.token,
        loginAt: data.loginAt,
      });
      if (session.error) {
        // Admin + shop were created; fall back to manual sign-in.
        setAdminExists(true);
        setShowSetup(false);
        toast({
          title: 'Setup complete',
          description: 'Admin created. Please sign in.',
        });
        return;
      }

      toast({
        title: 'Shop ready',
        description: 'You can add items from Products.',
      });
    } catch (error: unknown) {
      notifyError(error, 'Setup Failed', 'Failed to complete setup');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (showSetup) {
    return (
      <AuthShell>
        <LoginWindow
          title="Initial Setup"
          statusLeft="First-time setup"
          brandName={editionBrand.name}
          brandTagline={editionBrand.tagline}
          brandEdition={editionBrand.edition}
        >
          <form onSubmit={handleSetup} className="space-y-3">
            <p className="text-xs text-muted-foreground pb-1">Create the shop admin account.</p>
            <FormRow label="Full Name" htmlFor="fullName" required>
              <Input
                id="fullName"
                type="text"
                placeholder="Admin User"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="h-8 text-sm"
              />
            </FormRow>
            <FormRow label="Email" htmlFor="email" required>
              <Input
                id="email"
                type="email"
                placeholder="admin@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                className="h-8 text-sm"
              />
            </FormRow>
            <FormRow label="Password" htmlFor="password" required>
              <PasswordInput
                id="password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="new-password"
                className="h-8 text-sm"
              />
            </FormRow>

            <div className="flex justify-between gap-2 pt-2 border-t border-border/70 mt-1">
              <Button type="button" variant="outline" size="sm" className="h-8 min-w-[88px]" onClick={closeSetup}>
                Cancel
              </Button>
              <Button type="submit" size="sm" className="h-8 min-w-[120px] font-bold" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    Working…
                  </>
                ) : (
                  'Finish Setup'
                )}
              </Button>
            </div>
          </form>
        </LoginWindow>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <LoginWindow
        title="User Login"
        statusLeft="Secure login"
        brandName={editionBrand.name}
        brandTagline={editionBrand.tagline}
        brandEdition={editionBrand.edition}
        footer={
          adminExists === false ? (
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <p className="text-[11px] text-muted-foreground">No admin account found on this shop PC.</p>
              <Button variant="outline" size="sm" className="h-8 shrink-0" onClick={openSetup}>
                <Shield className="w-3.5 h-3.5 mr-1.5" />
                Setup Shop
              </Button>
            </div>
          ) : undefined
        }
      >
        <form onSubmit={handleLogin} className="space-y-3">
          <FormRow label="Email / User" htmlFor="email">
            <Input
              id="email"
              type="email"
              placeholder="admin@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              autoFocus
              className="h-8 text-sm"
            />
          </FormRow>
          <FormRow label="Password" htmlFor="password">
            <PasswordInput
              id="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              className="h-8 text-sm"
            />
          </FormRow>

          <div className="flex justify-end gap-2 pt-2 border-t border-border/70 mt-1">
            <Button type="submit" size="sm" className="h-8 min-w-[100px] font-bold" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                  Signing in…
                </>
              ) : (
                'Sign In'
              )}
            </Button>
          </div>
        </form>
      </LoginWindow>
    </AuthShell>
  );
}
