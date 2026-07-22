import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { canAccessPage, getDefaultRoute, type PageId } from '@/lib/permissions';
import { Loader2 } from 'lucide-react';

interface ProtectedRouteProps {
  children: React.ReactNode;
  /** @deprecated Use `page` instead */
  requireAdmin?: boolean;
  /** Single page, or any-of list (e.g. Item Master hub). */
  page?: PageId | PageId[];
  fallback?: string;
}

function samePath(a: string, b: string) {
  const normalize = (p: string) => p.replace(/\/+$/, '') || '/';
  return normalize(a.split('?')[0]) === normalize(b.split('?')[0]);
}

export function ProtectedRoute({
  children,
  requireAdmin = false,
  page,
  fallback,
}: ProtectedRouteProps) {
  const { user, role, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  const redirectTo = fallback ?? getDefaultRoute(role, user.permissions);

  if (requireAdmin && role !== 'admin') {
    if (samePath(redirectTo, location.pathname) || redirectTo === '/auth') {
      return <Navigate to="/auth" replace />;
    }
    return <Navigate to={redirectTo} replace />;
  }

  if (page) {
    const pages = Array.isArray(page) ? page : [page];
    const allowed = pages.some((p) => canAccessPage(role, p, user.permissions));
    if (!allowed) {
      // Avoid redirect loops when the fallback page is also inaccessible.
      if (samePath(redirectTo, location.pathname) || redirectTo === '/auth') {
        return <Navigate to="/auth" replace />;
      }
      return <Navigate to={redirectTo} replace />;
    }
  }

  return <>{children}</>;
}
