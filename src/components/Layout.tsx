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
  RotateCcw
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';

export function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, role, isAdmin, signOut } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const cashierNavigation = [
    { name: 'Dashboard', href: '/', icon: LayoutDashboard },
    { name: 'POS', href: '/pos', icon: ShoppingCart },
    { name: 'Customers', href: '/customers', icon: Users },
    { name: 'Invoices', href: '/invoices', icon: FileText },
    { name: 'Returns', href: '/returns', icon: RotateCcw },
    { name: 'About', href: '/about', icon: Info },
  ];

  const adminMainNavigation = [
    ...cashierNavigation,
    { name: 'Products', href: '/products', icon: Package },
    { name: 'Analytics', href: '/analytics', icon: BarChart3 },
  ];

  const mainNavigation = isAdmin ? adminMainNavigation : cashierNavigation;

  const adminSectionNav = isAdmin
    ? [
        { name: 'Users', href: '/users', icon: Shield },
        { name: 'Admin', href: '/admin', icon: Settings },
      ]
    : [];

  const handleLogout = async () => {
    await signOut();
    navigate('/auth');
  };

  const NavContent = ({ onNavigate }: { onNavigate?: () => void }) => (
    <>
      <div className="p-4 md:p-6 flex items-center gap-2">
        <img src="/favicon.ico" alt="POS" className="w-7 h-7" />
        <h1 className="text-xl md:text-2xl font-bold text-primary">POS System</h1>
      </div>
      <nav className="space-y-1 px-3 flex-1">
        {/* Main Navigation */}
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

        {/* Admin Section */}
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
              <p className="text-sm font-medium truncate">{user.email}</p>
              <Badge variant={isAdmin ? 'default' : 'secondary'} className="text-xs">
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
      {/* Mobile Header - Fixed/Sticky */}
      <header className="md:hidden fixed top-0 left-0 right-0 z-50 flex items-center justify-between p-4 border-b border-border bg-card">
        <div className="flex items-center gap-2">
          <img src="/favicon.ico" alt="POS" className="w-6 h-6" />
          <h1 className="text-xl font-bold text-primary">POS System</h1>
        </div>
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

      {/* Desktop Sidebar - Fixed/Sticky */}
      <aside className="hidden md:flex md:fixed md:inset-y-0 md:left-0 w-64 bg-card border-r border-border flex-col z-40">
        <NavContent />
      </aside>
      
      {/* Main Content - with proper offset for fixed nav */}
      <main className="flex-1 overflow-auto pt-[65px] md:pt-0 md:ml-64">
        {children}
      </main>
    </div>
  );
}
