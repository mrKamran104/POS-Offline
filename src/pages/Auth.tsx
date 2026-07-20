import { useState, useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { Loader2, Shield, Lock } from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { DeveloperFooter } from '@/components/DeveloperFooter';
import { BRAND } from '@/lib/branding';
import { getDefaultRoute } from '@/lib/permissions';
import { notifyError } from '@/lib/notifyError';
import { TIMEZONE_OPTIONS } from '@/lib/shopLocale';
import { z } from 'zod';
import { cn } from '@/lib/utils';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';

const loginSchema = z.object({
  email: z.string().email('Please enter a valid email'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const setupSchema = z.object({
  email: z.string().email('Please enter a valid email'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  fullName: z.string().min(1, 'Name is required').max(100),
  companyName: z.string().min(1, 'Shop name is required').max(120),
});

function FormRow({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-1 items-center gap-1.5 sm:grid-cols-[120px_1fr] sm:gap-2">
      <Label
        htmlFor={htmlFor}
        className="text-left text-xs font-semibold text-foreground/85 sm:text-right"
      >
        {label}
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
  wide = false,
}: {
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  statusLeft?: string;
  wide?: boolean;
}) {
  return (
    <div
      className={cn(
        'w-full overflow-hidden rounded-md border border-primary/30 bg-card shadow-2xl shadow-primary/10',
        wide ? 'max-w-[min(520px,100%)]' : 'max-w-[min(440px,100%)]'
      )}
    >
      {/* Classic teal title bar */}
      <div className="flex items-center gap-2 bg-gradient-to-r from-primary via-primary to-primary/90 px-2.5 py-1.5 text-primary-foreground select-none">
        <Lock className="h-3.5 w-3.5 shrink-0 opacity-90" />
        <span className="flex-1 text-sm font-bold truncate">{title}</span>
        <span className="hidden sm:inline text-[10px] font-semibold uppercase tracking-wider opacity-75">
          {BRAND.name}
        </span>
        <div className="flex items-center gap-0.5 ml-1" aria-hidden>
          <span className="h-3.5 w-3.5 rounded-[2px] border border-white/35 bg-white/10" />
          <span className="h-3.5 w-3.5 rounded-[2px] border border-white/35 bg-white/10" />
          <span className="h-3.5 w-3.5 rounded-[2px] border border-white/50 bg-white/20" />
        </div>
      </div>

      {/* Brand strip */}
      <div className="flex items-center gap-3 border-b border-primary/10 bg-primary/[0.05] px-4 py-3">
        <BrandLogo variant="mark" className="h-10 w-10 shrink-0" />
        <div className="min-w-0">
          <p className="text-lg font-bold tracking-tight text-primary leading-snug">
            {BRAND.name}
          </p>
          <p className="mt-0.5 pb-0.5 text-[11px] text-muted-foreground leading-snug">{BRAND.tagline}</p>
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
  const { user, loading, signIn } = useAuth();
  const { toast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [shopPhone, setShopPhone] = useState('');
  const [currencySymbol, setCurrencySymbol] = useState('Rs');
  const [timezone, setTimezone] = useState('Asia/Karachi');
  const [loadDemo, setLoadDemo] = useState(true);
  const [setupStep, setSetupStep] = useState(1);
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
        // Don't hide first-time setup if the API is temporarily unavailable.
        if (!cancelled) setAdminExists(false);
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
    setSetupStep(1);
  };

  const closeSetup = () => {
    setShowSetup(false);
    setSetupStep(1);
  };

  const goNextSetup = () => {
    if (setupStep === 1) {
      const v = setupSchema.pick({ fullName: true, email: true, password: true }).safeParse({
        fullName,
        email,
        password,
      });
      if (!v.success) {
        toast({
          variant: 'destructive',
          title: 'Validation Error',
          description: v.error.errors[0].message,
        });
        return;
      }
      setSetupStep(2);
      return;
    }
    if (setupStep === 2) {
      const v = setupSchema.pick({ companyName: true }).safeParse({ companyName });
      if (!v.success) {
        toast({
          variant: 'destructive',
          title: 'Validation Error',
          description: v.error.errors[0].message,
        });
        return;
      }
      setSetupStep(3);
    }
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (setupStep < 3) {
      goNextSetup();
      return;
    }

    const validation = setupSchema.safeParse({ email, password, fullName, companyName });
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
      await api.setup({
        email,
        password,
        fullName,
        companyName: companyName.trim(),
        phone: shopPhone.trim(),
        currencySymbol: currencySymbol.trim() || 'Rs',
        timezone: timezone || 'Asia/Karachi',
        loadDemo,
      });

      const { error } = await signIn(email, password);
      if (error) {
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
        description: loadDemo
          ? 'Demo catalog loaded — open POS to try a sale.'
          : 'You can add items from Item Master.',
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
          title={`Initial Setup — Step ${setupStep} of 3`}
          statusLeft="First-time setup"
          wide
        >
          <form onSubmit={handleSetup} className="space-y-3">
            <div className="flex gap-1.5 pb-1">
              {[1, 2, 3].map((s) => (
                <div
                  key={s}
                  className={cn(
                    'h-1 flex-1 rounded-full',
                    s <= setupStep ? 'bg-primary' : 'bg-muted'
                  )}
                />
              ))}
            </div>

            {setupStep === 1 && (
              <>
                <p className="text-xs text-muted-foreground pb-1">Create the shop admin account.</p>
                <FormRow label="Full Name" htmlFor="fullName">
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
                <FormRow label="Email" htmlFor="email">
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
                <FormRow label="Password" htmlFor="password">
                  <Input
                    id="password"
                    type="password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    autoComplete="new-password"
                    className="h-8 text-sm"
                  />
                </FormRow>
              </>
            )}

            {setupStep === 2 && (
              <>
                <p className="text-xs text-muted-foreground pb-1">
                  Shop name appears on receipts. Admin can edit later in Templates / Settings.
                </p>
                <FormRow label="Shop Name" htmlFor="companyName">
                  <Input
                    id="companyName"
                    type="text"
                    placeholder="e.g. Ali General Store"
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    required
                    className="h-8 text-sm"
                  />
                </FormRow>
                <FormRow label="Phone" htmlFor="shopPhone">
                  <Input
                    id="shopPhone"
                    type="text"
                    placeholder="Optional"
                    value={shopPhone}
                    onChange={(e) => setShopPhone(e.target.value)}
                    className="h-8 text-sm"
                  />
                </FormRow>
                <FormRow label="Currency" htmlFor="currencySymbol">
                  <Input
                    id="currencySymbol"
                    type="text"
                    placeholder="Rs"
                    value={currencySymbol}
                    onChange={(e) => setCurrencySymbol(e.target.value)}
                    maxLength={8}
                    className="h-8 text-sm max-w-[120px]"
                  />
                </FormRow>
                <FormRow label="Timezone" htmlFor="timezone">
                  <Select value={timezone} onValueChange={setTimezone}>
                    <SelectTrigger id="timezone" className="h-8 text-sm">
                      <SelectValue placeholder="Select timezone" />
                    </SelectTrigger>
                    <SelectContent>
                      {TIMEZONE_OPTIONS.map((tz) => (
                        <SelectItem key={tz.value} value={tz.value}>
                          {tz.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormRow>
              </>
            )}

            {setupStep === 3 && (
              <>
                <p className="text-xs text-muted-foreground pb-1">
                  Sample catalog fills Item Master so POS is not empty. Clear anytime from Settings.
                </p>
                <div className="flex items-center justify-between gap-3 rounded-md border bg-muted/30 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">Load demo catalog</p>
                    <p className="text-[11px] text-muted-foreground">
                      ~20 items, 2 customers, 1 supplier (marked Demo)
                    </p>
                  </div>
                  <Switch checked={loadDemo} onCheckedChange={setLoadDemo} />
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Receipt printer: configure later under Templates after you sign in.
                </p>
              </>
            )}

            <div className="flex justify-between gap-2 pt-2 border-t border-border/70 mt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 min-w-[88px]"
                onClick={() => (setupStep === 1 ? closeSetup() : setSetupStep((s) => s - 1))}
              >
                {setupStep === 1 ? 'Cancel' : 'Back'}
              </Button>
              <Button type="submit" size="sm" className="h-8 min-w-[120px] font-bold" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                    Working…
                  </>
                ) : setupStep < 3 ? (
                  'Next'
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
            <Input
              id="password"
              type="password"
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
