import { useState } from 'react';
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
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/hooks/usePermissions';
import { type PageId } from '@/lib/permissions';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { BrandHeader } from '@/components/BrandLogo';

type NavItem = {
  name: string;
  href: string;
  icon: LucideIcon;
  page: PageId;
};

const MAIN_NAV: NavItem[] = [
  { name: 'Dashboard', href: '/', icon: LayoutDashboard, page: 'dashboard' },
  { name: 'POS', href: '/pos', icon: ShoppingCart, page: 'pos' },
  { name: 'Customers', href: '/customers', icon: Users, page: 'customers' },
  { name: 'Invoices', href: '/invoices', icon: FileText, page: 'invoices' },
  { name: 'Returns', href: '/returns', icon: RotateCcw, page: 'returns' },
  { name: 'Products', href: '/products', icon: Package, page: 'products' },
  { name: 'Analytics', href: '/analytics', icon: BarChart3, page: 'analytics' },
  { name: 'About', href: '/about', icon: Info, page: 'about' },
];

const ADMIN_NAV: NavItem[] = [
  { name: 'Shop Accounts', href: '/users', icon: Shield, page: 'users' },
  { name: 'Templates', href: '/templates', icon: LayoutTemplate, page: 'templates' },
  { name: 'Settings', href: '/settings', icon: Settings, page: 'settings' },
];

export function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, role, isAdmin, signOut } = useAuth();
  const { canAccessPage } = usePermissions();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const mainNavigation = MAIN_NAV.filter((item) => canAccessPage(item.page));
  const adminSectionNav = ADMIN_NAV.filter((item) => canAccessPage(item.page));

  const handleLogout = async () => {
    await signOut();
    navigate('/auth');
  };

  const NavContent = ({ onNavigate }: { onNavigate?: () => void }) => (
    <>
      <BrandHeader className="p-4 md:p-6" titleClassName="text-xl md:text-2xl" />
      <nav className="space-y-1 px-3 pb-4 flex-1 overflow-y-auto min-h-0">
        {mainNavigation.map((item) => {
          const Icon = item.icon;
          const isActive = location.pathname === item.href;
          return (
            <Link
              key={item.name}
              to={item.href}
              onClick={onNavigate}
              className={cn(
                'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                isActive
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
              )}
            >
              <Icon className="w-5 h-5" />
              {item.name}
            </Link>
          );
        })}

        {adminSectionNav.length > 0 && (
          <>
            <div className="pt-4 pb-2">
              <p className="px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Admin
              </p>
            </div>
            {adminSectionNav.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname === item.href;
              return (
                <Link
                  key={item.name}
                  to={item.href}
                  onClick={onNavigate}
                  className={cn(
                    'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
                  )}
                >
                  <Icon className="w-5 h-5" />
                  {item.name}
                </Link>
              );
            })}
          </>
        )}
      </nav>

      {user && (
        <div className="p-4 border-t border-border space-y-3">
          <Link
            to="/profile"
            onClick={onNavigate}
            className={cn(
              'flex items-center gap-2 px-2 py-2 rounded-lg transition-colors',
              location.pathname === '/profile' ? 'bg-accent' : 'hover:bg-accent/50'
            )}
          >
            <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center">
              <UserIcon className="w-4 h-4 text-primary" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{user.fullName || user.email}</p>
              <Badge variant={isAdmin ? 'default' : 'secondary'} className="text-xs capitalize">
                {role || 'cashier'}
              </Badge>
            </div>
          </Link>
          <Button variant="outline" size="sm" className="w-full" onClick={handleLogout}>
            <LogOut className="w-4 h-4 mr-2" />
            Sign Out
          </Button>
      </div>
    )}
    </>
  );

  return (
    <div className="min-h-screen flex flex-col md:flex-row">
      <header className="md:hidden fixed top-0 left-0 right-0 z-50 flex items-center justify-between p-4 border-b border-border bg-card">
        <BrandHeader titleClassName="text-xl" />
        <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon">
              <Menu className="w-6 h-6" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[280px] p-0 flex flex-col">
            <NavContent onNavigate={() => setMobileMenuOpen(false)} />
          </SheetContent>
        </Sheet>
      </header>

      <aside className="hidden md:flex md:fixed md:inset-y-0 md:left-0 w-64 bg-card border-r border-border flex-col z-40">
        <NavContent />
      </aside>

      <main className="flex min-h-0 flex-1 flex-col overflow-auto pt-[65px] md:ml-64 md:pt-0">
        {children}
      </main>
    </div>
  );
}
