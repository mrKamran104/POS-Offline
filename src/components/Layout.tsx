import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Package,
  Users,
  ShoppingCart,
  LogOut,
  Shield,
  UserIcon,
  FileText,
  BarChart3,
  Menu,
  Info,
  Settings,
  Truck,
  PackagePlus,
  CalendarCheck,
  SlidersHorizontal,
  Boxes,
  ClipboardList,
  TrendingUp,
  Receipt,
  FilePenLine,
  ScrollText,
  CircleDollarSign,
  Clock,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/hooks/usePermissions';
import { useInvoiceSettings } from '@/hooks/useInvoiceSettings';
import { mergePrintTemplate } from '@/lib/print/types';
import { type PageId } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { BrandHeader } from '@/components/BrandLogo';
import { ServerConnectionBanner } from '@/components/ServerConnectionBanner';
import { useEditionBrand } from '@/hooks/useEditionBrand';
import {
  readSidebarCollapsed,
  sidebarWidthPx,
  writeSidebarCollapsed,
} from '@/lib/sidebarLayout';
import { useSessionClock } from '@/hooks/useSessionClock';

type NavItem = {
  name: string;
  href: string;
  icon: LucideIcon;
  page: PageId;
};

type NavGroup = {
  id: string;
  label: string;
  items: NavItem[];
};

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'sales',
    label: 'Sales',
    items: [
      { name: 'POS', href: '/pos', icon: ShoppingCart, page: 'pos' },
      { name: 'Sales', href: '/sales', icon: FileText, page: 'invoices' },
      { name: 'Day Close', href: '/day-close', icon: CalendarCheck, page: 'dayClose' },
    ],
  },
  {
    id: 'masters',
    label: 'Masters',
    items: [
      { name: 'Customers', href: '/customers', icon: Users, page: 'customers' },
      { name: 'Suppliers', href: '/suppliers', icon: Truck, page: 'suppliers' },
      { name: 'Purchases', href: '/purchases', icon: PackagePlus, page: 'purchases' },
      { name: 'Vouchers', href: '/vouchers', icon: Receipt, page: 'payables' },
      { name: 'Stock Adjust', href: '/stock-adjust', icon: SlidersHorizontal, page: 'stockAdjust' },
      { name: 'Products', href: '/products', icon: Package, page: 'products' },
      { name: 'Quotations', href: '/quotations', icon: FilePenLine, page: 'quotations' },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    items: [
      { name: 'Sales Report', href: '/sales-report', icon: BarChart3, page: 'analytics' },
      { name: 'Stock Report', href: '/stock-report', icon: Boxes, page: 'stockReport' },
      { name: 'Purchase Report', href: '/purchase-report', icon: ClipboardList, page: 'purchaseReport' },
      { name: 'Profit & Loss', href: '/profit-loss', icon: CircleDollarSign, page: 'profitLoss' },
      { name: 'Item Profit', href: '/item-profit', icon: TrendingUp, page: 'itemProfit' },
      { name: 'Customer Aging', href: '/customers?view=aging', icon: Clock, page: 'agingReport' },
      { name: 'Audit Log', href: '/audit-log', icon: ScrollText, page: 'auditReport' },
    ],
  },
  {
    id: 'system',
    label: 'System',
    items: [
      { name: 'Expenses', href: '/expenses', icon: Receipt, page: 'expenses' },
      { name: 'Users', href: '/users', icon: Shield, page: 'users' },
      { name: 'Settings', href: '/settings', icon: Settings, page: 'settings' },
      { name: 'About', href: '/about', icon: Info, page: 'about' },
    ],
  },
];

function navHrefActive(pathname: string, search: string, href: string): boolean {
  const qIndex = href.indexOf('?');
  const path = qIndex >= 0 ? href.slice(0, qIndex) : href;
  const query = qIndex >= 0 ? href.slice(qIndex + 1) : '';
  if (pathname !== path) return false;
  const have = new URLSearchParams(search);
  if (!query) {
    if (path === '/customers') return have.get('view') !== 'aging';
    return true;
  }
  const want = new URLSearchParams(query);
  for (const [k, v] of want.entries()) {
    if (have.get(k) !== v) return false;
  }
  return true;
}

function navClass(active: boolean, collapsed: boolean) {
  return cn(
    'group relative flex items-center rounded-md text-[13px] font-medium transition-colors',
    collapsed ? 'justify-center px-0 py-2' : 'gap-2.5 px-2.5 py-1.5',
    active
      ? 'bg-primary text-primary-foreground shadow-sm'
      : 'text-sidebar-foreground/85 hover:bg-primary/10 hover:text-primary'
  );
}

/** Dot-circle control to collapse / expand the desktop menu */
function MenuDotToggle({
  collapsed,
  onToggle,
}: {
  collapsed: boolean;
  onToggle: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          onClick={onToggle}
          aria-label={collapsed ? 'Show menu' : 'Hide menu'}
          title={collapsed ? 'Show menu (Ctrl+\\)' : 'Hide menu (Ctrl+\\)'}
          className={cn(
            'absolute top-1/2 z-50 -translate-y-1/2',
            'flex h-7 w-7 items-center justify-center rounded-full',
            'border border-primary/35 bg-card text-primary shadow-md',
            'hover:bg-primary hover:text-primary-foreground hover:border-primary',
            'transition-colors focus-visible:outline-none focus-visible:ring-0',
            '-right-3.5'
          )}
        >
          <span className="flex flex-col items-center justify-center gap-[3px]" aria-hidden>
            <span className="h-1 w-1 rounded-full bg-current" />
            <span className="h-1 w-1 rounded-full bg-current" />
            <span className="h-1 w-1 rounded-full bg-current" />
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" className="text-xs">
        {collapsed ? 'Show menu' : 'Hide menu'}
        <span className="ml-1.5 text-muted-foreground">Ctrl+\</span>
      </TooltipContent>
    </Tooltip>
  );
}

type NavContentProps = {
  groups: NavGroup[];
  pathname: string;
  search: string;
  collapsed?: boolean;
  onNavigate?: () => void;
  user: { fullName?: string | null; email?: string | null } | null;
  role: string | null;
  isAdmin: boolean;
  showProfile?: boolean;
  loginAt: string | null;
  onLogout: () => void;
};

/** Stable component (not nested in Layout) so route changes don't remount and reset scroll */
function NavContent({
  groups,
  pathname,
  search,
  collapsed = false,
  onNavigate,
  user,
  role,
  isAdmin,
  showProfile = true,
  loginAt,
  onLogout,
}: NavContentProps) {
  const session = useSessionClock(loginAt, 30_000);
  const displayName = user?.fullName || user?.email || 'User';
  const { edition } = useEditionBrand();

  return (
    <>
      <div
        className={cn(
          'border-b border-sidebar-border bg-gradient-to-br from-primary/18 via-primary/6 to-transparent',
          collapsed ? 'px-1.5 py-2.5 flex justify-center' : 'px-3 py-3.5'
        )}
      >
        <BrandHeader
          edition={edition}
          showTitle={!collapsed}
          showTagline={!collapsed}
          className={collapsed ? 'justify-center' : undefined}
        />
      </div>

      <nav
        className={cn(
          'flex-1 overflow-y-auto min-h-0 py-2 space-y-3',
          collapsed ? 'px-1' : 'px-2'
        )}
      >
        {groups.map((group) => (
          <div key={group.id}>
            {!collapsed ? (
              <p className="px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-primary/60">
                {group.label}
              </p>
            ) : (
              <div className="mx-2 mb-1 border-t border-sidebar-border/80" />
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive =
                  navHrefActive(pathname, search, item.href) ||
                  (item.page === 'settings' &&
                    (pathname === '/settings' || pathname === '/templates')) ||
                  (item.page === 'suppliers' &&
                    (pathname === '/suppliers' || pathname === '/supplier-payments'));
                const link = (
                  <Link
                    to={item.href}
                    onClick={onNavigate}
                    className={navClass(isActive, collapsed)}
                  >
                    {isActive && !collapsed && (
                      <span className="absolute left-0 top-1 bottom-1 w-0.5 rounded-r bg-primary-foreground/90" />
                    )}
                    <Icon className="w-4 h-4 shrink-0 opacity-90" />
                    {!collapsed && <span className="truncate">{item.name}</span>}
                  </Link>
                );
                if (!collapsed) {
                  return <div key={item.name}>{link}</div>;
                }
                return (
                  <Tooltip key={item.name}>
                    <TooltipTrigger asChild>{link}</TooltipTrigger>
                    <TooltipContent side="right" className="text-xs">
                      {item.name}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {user && (
        <div
          className={cn(
            'border-t border-sidebar-border bg-primary/[0.04] space-y-2',
            collapsed ? 'p-1.5' : 'p-2'
          )}
        >
          {collapsed ? (
            <>
              {showProfile && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Link
                    to="/profile"
                    onClick={onNavigate}
                    className={cn(
                      'flex items-center justify-center rounded-md p-1.5 transition-colors',
                      pathname === '/profile'
                        ? 'bg-primary/15 ring-1 ring-primary/20'
                        : 'hover:bg-primary/10'
                    )}
                  >
                    <UserIcon className="w-4 h-4 text-primary" />
                  </Link>
                </TooltipTrigger>
                <TooltipContent side="right" className="text-xs space-y-1">
                  <p className="font-medium">{displayName}</p>
                  {session && (
                    <div className="space-y-0.5 text-muted-foreground">
                      <p>
                        Login Time:{' '}
                        <span className="text-foreground tabular-nums">{session.loginLabel}</span>
                      </p>
                      <p>
                        Session Time:{' '}
                        <span className="text-foreground tabular-nums">{session.elapsed}</span>
                      </p>
                    </div>
                  )}
                </TooltipContent>
              </Tooltip>
              )}
              {!showProfile && (
                <div className="flex items-center justify-center rounded-md p-1.5">
                  <UserIcon className="w-4 h-4 text-primary" />
                </div>
              )}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-full border-primary/25 text-primary hover:bg-primary/10"
                    onClick={onLogout}
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right" className="text-xs">
                  Sign Out
                </TooltipContent>
              </Tooltip>
            </>
          ) : (
            <>
              {showProfile ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Link
                    to="/profile"
                    onClick={onNavigate}
                    className={cn(
                      'flex items-center gap-2 px-2 py-1.5 rounded-md transition-colors border border-transparent',
                      pathname === '/profile'
                        ? 'bg-primary/15 border-primary/20'
                        : 'hover:bg-primary/10'
                    )}
                  >
                    <div className="w-7 h-7 rounded-md bg-primary/15 flex items-center justify-center ring-1 ring-primary/20 shrink-0">
                      <UserIcon className="w-3.5 h-3.5 text-primary" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold truncate text-sidebar-foreground">
                        {displayName}
                      </p>
                      <Badge
                        variant={isAdmin ? 'default' : 'secondary'}
                        className="text-[10px] capitalize h-4 px-1.5"
                      >
                        {role || 'cashier'}
                      </Badge>
                    </div>
                  </Link>
                </TooltipTrigger>
                <TooltipContent side="top" align="start" className="text-xs space-y-1">
                  <p className="font-medium">{displayName}</p>
                  {session ? (
                    <div className="space-y-0.5 text-muted-foreground">
                      <p>
                        Login Time:{' '}
                        <span className="text-foreground tabular-nums">{session.loginLabel}</span>
                      </p>
                      <p>
                        Session Time:{' '}
                        <span className="text-foreground tabular-nums">{session.elapsed}</span>
                      </p>
                    </div>
                  ) : (
                    <p className="text-muted-foreground">Open profile</p>
                  )}
                </TooltipContent>
              </Tooltip>
              ) : (
                <div className="flex items-center gap-2 px-2 py-1.5 rounded-md">
                  <div className="w-7 h-7 rounded-md bg-primary/15 flex items-center justify-center ring-1 ring-primary/20 shrink-0">
                    <UserIcon className="w-3.5 h-3.5 text-primary" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold truncate text-sidebar-foreground">
                      {displayName}
                    </p>
                    <Badge
                      variant={isAdmin ? 'default' : 'secondary'}
                      className="text-[10px] capitalize h-4 px-1.5"
                    >
                      {role || 'cashier'}
                    </Badge>
                  </div>
                </div>
              )}
              <Button
                variant="outline"
                size="sm"
                className="w-full h-8 border-primary/25 text-primary hover:bg-primary/10 hover:text-primary"
                onClick={onLogout}
              >
                <LogOut className="w-3.5 h-3.5 mr-1.5" />
                Sign Out
              </Button>
            </>
          )}
        </div>
      )}
    </>
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, role, isAdmin, loginAt, signOut } = useAuth();
  const { canAccessPage } = usePermissions();
  const { settings: invoiceSettings } = useInvoiceSettings();
  const enableDayClose = mergePrintTemplate(invoiceSettings.templateConfig).enableDayClose;
  const enableSuppliers = mergePrintTemplate(invoiceSettings.templateConfig).enableSuppliers;
  const enablePurchases = mergePrintTemplate(invoiceSettings.templateConfig).enablePurchases;
  const enableCustomers = mergePrintTemplate(invoiceSettings.templateConfig).enableCustomers;
  const enableQuotations = mergePrintTemplate(invoiceSettings.templateConfig).enableQuotations;
  const { edition } = useEditionBrand();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);

  useEffect(() => {
    writeSidebarCollapsed(sidebarCollapsed);
    document.documentElement.style.setProperty(
      '--app-sidebar-w',
      `${sidebarWidthPx(sidebarCollapsed)}px`
    );
  }, [sidebarCollapsed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === '\\' || e.code === 'Backslash')) {
        e.preventDefault();
        setSidebarCollapsed((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const sidebarW = sidebarWidthPx(sidebarCollapsed);

  const groups = useMemo(
    () =>
      NAV_GROUPS.map((g) => ({
        ...g,
        items: g.items
          .map((item) => {
            if (item.page === 'settings') {
              return {
                ...item,
                href: '/settings',
              };
            }
            if (item.page === 'suppliers') {
              return {
                ...item,
                href: canAccessPage('suppliers') ? '/suppliers' : '/supplier-payments',
              };
            }
            return item;
          })
          .filter((item) => {
          if (item.page === 'dayClose' && !enableDayClose) return false;
          if (item.page === 'suppliers' && !enableSuppliers) return false;
          if (item.page === 'purchases' && !enablePurchases) return false;
          if (item.page === 'purchaseReport' && !enablePurchases) return false;
          if (item.page === 'customers' && !enableCustomers) return false;
          if (item.page === 'quotations' && !enableQuotations) return false;
          if (item.page === 'products') {
            return (
              canAccessPage('products') ||
              canAccessPage('priceList') ||
              canAccessPage('labels')
            );
          }
          if (item.page === 'purchases') {
            return canAccessPage('purchases') || canAccessPage('purchaseReturns');
          }
          if (item.page === 'invoices') {
            return canAccessPage('invoices') || canAccessPage('returns');
          }
          if (item.page === 'analytics') {
            return canAccessPage('analytics') || canAccessPage('salePurchaseReport');
          }
          if (item.page === 'agingReport') {
            return enableCustomers && canAccessPage('agingReport');
          }
          if (item.page === 'customers') {
            return (
              canAccessPage('customers') ||
              canAccessPage('credit') ||
              canAccessPage('agingReport')
            );
          }
          if (item.page === 'suppliers') {
            return canAccessPage('suppliers') || canAccessPage('payables');
          }
          if (item.href === '/vouchers') {
            return canAccessPage('payables') || canAccessPage('credit');
          }
          if (item.page === 'settings') {
            return canAccessPage('settings');
          }
          return canAccessPage(item.page);
        }),
      })).filter((g) => g.items.length > 0),
    [canAccessPage, enableDayClose, enableSuppliers, enablePurchases, enableCustomers, enableQuotations]
  );

  const handleLogout = async () => {
    await signOut();
    navigate('/auth');
  };

  const toggleSidebar = () => setSidebarCollapsed((v) => !v);

  const navProps = {
    groups,
    pathname: location.pathname,
    search: location.search,
    user,
    role,
    isAdmin,
    showProfile: canAccessPage('profile'),
    loginAt,
    onLogout: handleLogout,
  };

  return (
    <TooltipProvider delayDuration={200}>
      <div className="flex h-dvh max-h-dvh flex-col overflow-hidden bg-background md:flex-row">
        {/* Mobile nav — in-flow (avoids fixed header + content offset bugs) */}
        <header
          className={cn(
            'z-50 flex shrink-0 items-center justify-between gap-2 border-b border-primary/20',
            'bg-gradient-to-r from-primary/15 via-card to-accent/10 px-2.5 py-2 md:hidden',
            'pt-[max(0.5rem,env(safe-area-inset-top))]'
          )}
        >
          <BrandHeader
            edition={edition}
            className="min-w-0 flex-1"
            titleClassName="text-base text-primary sm:text-lg"
          />
          <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
            <SheetTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                className="h-9 w-9 shrink-0 border-primary/30 text-primary hover:bg-primary/10"
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="flex w-[min(20rem,88vw)] flex-col border-sidebar-border bg-sidebar p-0"
            >
              <NavContent {...navProps} onNavigate={() => setMobileMenuOpen(false)} />
            </SheetContent>
          </Sheet>
        </header>

        {/* Desktop sidebar */}
        <aside
          className={cn(
            'relative z-40 hidden border-r border-sidebar-border bg-sidebar text-sidebar-foreground',
            'shadow-[2px_0_12px_-4px_rgba(0,120,140,0.12)] md:fixed md:inset-y-0 md:left-0 md:flex md:flex-col',
            'transition-[width] duration-200 ease-out'
          )}
          style={{ width: sidebarW }}
        >
          <NavContent {...navProps} collapsed={sidebarCollapsed} />
          <MenuDotToggle collapsed={sidebarCollapsed} onToggle={toggleSidebar} />
        </aside>

        {/* Main column */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden transition-[margin] duration-200 ease-out md:ml-[var(--app-sidebar-w,220px)]">
          <ServerConnectionBanner />
          <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-gradient-to-br from-background via-background to-primary/[0.03]">
            {children}
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}
