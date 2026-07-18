import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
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
  RotateCcw,
  LayoutTemplate,
  Truck,
  PackagePlus,
  Wallet,
  CalendarCheck,
  PackageMinus,
  HandCoins,
  SlidersHorizontal,
  Boxes,
  ClipboardList,
  TrendingUp,
  Hourglass,
  Receipt,
  Tag,
  FilePenLine,
  ListOrdered,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/hooks/usePermissions';
import { type PageId } from '@/lib/permissions';
import { getRouteTitle } from '@/lib/routeTitles';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { BrandHeader } from '@/components/BrandLogo';
import { usePrintAssets } from '@/hooks/usePrintAssets';
import { useShopLocale } from '@/hooks/useShopLocale';
import { BRAND } from '@/lib/branding';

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
      { name: 'Sale Register', href: '/invoices', icon: FileText, page: 'invoices' },
      { name: 'Sale Return', href: '/returns', icon: RotateCcw, page: 'returns' },
      { name: 'Credit Ledger', href: '/credit', icon: Wallet, page: 'credit' },
      { name: 'Day Close', href: '/day-close', icon: CalendarCheck, page: 'dayClose' },
    ],
  },
  {
    id: 'masters',
    label: 'Masters',
    items: [
      { name: 'Customer Master', href: '/customers', icon: Users, page: 'customers' },
      { name: 'Supplier Master', href: '/suppliers', icon: Truck, page: 'suppliers' },
      { name: 'Purchase / Stock In', href: '/purchases', icon: PackagePlus, page: 'purchases' },
      { name: 'Purchase Return', href: '/purchase-returns', icon: PackageMinus, page: 'purchaseReturns' },
      { name: 'Supplier Payments', href: '/payables', icon: HandCoins, page: 'payables' },
      { name: 'Stock Adjustment', href: '/stock-adjust', icon: SlidersHorizontal, page: 'stockAdjust' },
      { name: 'Item Master', href: '/products', icon: Package, page: 'products' },
      { name: 'Price List', href: '/price-list', icon: ListOrdered, page: 'priceList' },
      { name: 'Quotation', href: '/quotations', icon: FilePenLine, page: 'quotations' },
    ],
  },
  {
    id: 'reports',
    label: 'Reports',
    items: [
      { name: 'Dashboard', href: '/', icon: LayoutDashboard, page: 'dashboard' },
      { name: 'Sales Report', href: '/analytics', icon: BarChart3, page: 'analytics' },
      { name: 'Stock Report', href: '/stock-report', icon: Boxes, page: 'stockReport' },
      { name: 'Purchase Report', href: '/purchase-report', icon: ClipboardList, page: 'purchaseReport' },
      { name: 'Item Profit', href: '/item-profit', icon: TrendingUp, page: 'itemProfit' },
      { name: 'Customer Aging', href: '/aging', icon: Hourglass, page: 'agingReport' },
    ],
  },
  {
    id: 'system',
    label: 'System',
    items: [
      { name: 'Cash Book / Expense', href: '/expenses', icon: Receipt, page: 'expenses' },
      { name: 'Barcode Labels', href: '/labels', icon: Tag, page: 'labels' },
      { name: 'About', href: '/about', icon: Info, page: 'about' },
    ],
  },
];

const ADMIN_NAV: NavItem[] = [
  { name: 'Shop Accounts', href: '/users', icon: Shield, page: 'users' },
  { name: 'Templates', href: '/templates', icon: LayoutTemplate, page: 'templates' },
  { name: 'Settings', href: '/settings', icon: Settings, page: 'settings' },
];

function navClass(active: boolean) {
  return cn(
    'group relative flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-[13px] font-medium transition-colors',
    active
      ? 'bg-primary text-primary-foreground shadow-sm'
      : 'text-sidebar-foreground/85 hover:bg-primary/10 hover:text-primary'
  );
}

export function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, role, isAdmin, signOut } = useAuth();
  const { canAccessPage } = usePermissions();
  const { settings } = usePrintAssets();
  const { formatDate } = useShopLocale();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const pageTitle = getRouteTitle(location.pathname);
  const shopName = settings?.companyName?.trim() || BRAND.name;
  const clockLabel = formatDate(now, 'short');

  const groups = useMemo(
    () =>
      NAV_GROUPS.map((g) => ({
        ...g,
        items: g.items.filter((item) => canAccessPage(item.page)),
      })).filter((g) => g.items.length > 0),
    [canAccessPage]
  );

  const adminSectionNav = ADMIN_NAV.filter((item) => canAccessPage(item.page));

  const handleLogout = async () => {
    await signOut();
    navigate('/auth');
  };

  const NavContent = ({ onNavigate }: { onNavigate?: () => void }) => (
    <>
      <div className="border-b border-sidebar-border bg-gradient-to-br from-primary/18 via-primary/6 to-transparent px-3 py-3">
        <BrandHeader titleClassName="text-lg text-primary" />
        <p className="mt-1 text-[10px] font-semibold uppercase tracking-wider text-primary/70 pl-10">
          Shop POS
        </p>
      </div>

      <nav className="flex-1 overflow-y-auto min-h-0 px-2 py-2 space-y-3">
        {groups.map((group) => (
          <div key={group.id}>
            <p className="px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-primary/60">
              {group.label}
            </p>
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive = location.pathname === item.href;
                return (
                  <Link
                    key={item.name}
                    to={item.href}
                    onClick={onNavigate}
                    className={navClass(isActive)}
                  >
                    {isActive && (
                      <span className="absolute left-0 top-1 bottom-1 w-0.5 rounded-r bg-primary-foreground/90" />
                    )}
                    <Icon className="w-4 h-4 shrink-0 opacity-90" />
                    <span className="truncate">{item.name}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}

        {adminSectionNav.length > 0 && (
          <div>
            <p className="px-2 mb-1 text-[10px] font-bold uppercase tracking-wider text-primary/60">
              Admin
            </p>
            <div className="space-y-0.5">
              {adminSectionNav.map((item) => {
                const Icon = item.icon;
                const isActive = location.pathname === item.href;
                return (
                  <Link
                    key={item.name}
                    to={item.href}
                    onClick={onNavigate}
                    className={navClass(isActive)}
                  >
                    {isActive && (
                      <span className="absolute left-0 top-1 bottom-1 w-0.5 rounded-r bg-primary-foreground/90" />
                    )}
                    <Icon className="w-4 h-4 shrink-0 opacity-90" />
                    <span className="truncate">{item.name}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      {user && (
        <div className="p-2 border-t border-sidebar-border bg-primary/[0.04] space-y-2">
          <Link
            to="/profile"
            onClick={onNavigate}
            className={cn(
              'flex items-center gap-2 px-2 py-1.5 rounded-md transition-colors border border-transparent',
              location.pathname === '/profile'
                ? 'bg-primary/15 border-primary/20'
                : 'hover:bg-primary/10'
            )}
          >
            <div className="w-7 h-7 rounded-md bg-primary/15 flex items-center justify-center ring-1 ring-primary/20">
              <UserIcon className="w-3.5 h-3.5 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold truncate text-sidebar-foreground">
                {user.fullName || user.email}
              </p>
              <Badge variant={isAdmin ? 'default' : 'secondary'} className="text-[10px] capitalize h-4 px-1.5">
                {role || 'cashier'}
              </Badge>
            </div>
          </Link>
          <Button
            variant="outline"
            size="sm"
            className="w-full h-8 border-primary/25 text-primary hover:bg-primary/10 hover:text-primary"
            onClick={handleLogout}
          >
            <LogOut className="w-3.5 h-3.5 mr-1.5" />
            Sign Out
          </Button>
        </div>
      )}
    </>
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background">
      {/* Mobile top */}
      <header className="md:hidden fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-3 py-2 border-b border-primary/20 bg-gradient-to-r from-primary/15 via-card to-accent/10">
        <BrandHeader titleClassName="text-lg text-primary" />
        <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <SheetTrigger asChild>
            <Button
              variant="outline"
              size="icon"
              className="h-9 w-9 border-primary/30 text-primary hover:bg-primary/10"
            >
              <Menu className="w-5 h-5" />
            </Button>
          </SheetTrigger>
          <SheetContent
            side="left"
            className="w-[260px] p-0 flex flex-col bg-sidebar border-sidebar-border"
          >
            <NavContent onNavigate={() => setMobileMenuOpen(false)} />
          </SheetContent>
        </Sheet>
      </header>

      {/* Desktop sidebar */}
      <aside className="hidden md:flex md:fixed md:inset-y-0 md:left-0 w-[220px] bg-sidebar text-sidebar-foreground border-r border-sidebar-border flex-col z-40 shadow-[2px_0_12px_-4px_rgba(0,120,140,0.12)]">
        <NavContent />
      </aside>

      {/* Main column: title bar + content */}
      <div className="flex min-h-0 flex-1 flex-col pt-[52px] md:ml-[220px] md:pt-0">
        <div className="hidden md:flex h-9 shrink-0 items-center justify-between gap-3 border-b border-primary/20 bg-gradient-to-r from-primary to-primary/85 px-3 text-primary-foreground">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-[11px] font-semibold uppercase tracking-wide opacity-80">
              {BRAND.name}
            </span>
            <span className="opacity-50">|</span>
            <span className="text-sm font-bold truncate">{pageTitle}</span>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-medium tabular-nums opacity-95">
            <span className="truncate max-w-[180px]">{shopName}</span>
            <span className="opacity-50">·</span>
            <span>{clockLabel}</span>
          </div>
        </div>

        <main className="flex min-h-0 flex-1 flex-col overflow-hidden bg-gradient-to-br from-background via-background to-primary/[0.03]">
          {children}
        </main>
      </div>
    </div>
  );
}
