import { Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { canAccessPage, getDefaultRoute, type PageId } from '@/lib/permissions';
import { Loader2 } from 'lucide-react';

interface ProtectedRouteProps {
  children: React.ReactNode;
  /** @deprecated Use `page` instead */
  requireAdmin?: boolean;
  page?: PageId;
  fallback?: string;
}

export function ProtectedRoute({
  children,
  requireAdmin = false,
  page,
  fallback,
}: ProtectedRouteProps) {
  const { user, role, loading } = useAuth();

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
    return <Navigate to={redirectTo} replace />;
  }

  if (page && !canAccessPage(role, page, user.permissions)) {
    return <Navigate to={redirectTo} replace />;
  }

  return <>{children}</>;
}
