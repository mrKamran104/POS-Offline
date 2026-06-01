import { Navigate, useLocation } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useLicense } from '@/hooks/useLicense';

export function LicenseGate({ children }: { children: React.ReactNode }) {
  const { loading, needsActivation, isLocked, isDesktop } = useLicense();
  const location = useLocation();

  if (!isDesktop) {
    return <>{children}</>;
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const onLicensePage = location.pathname === '/license';

  if ((needsActivation || isLocked) && !onLicensePage) {
    return <Navigate to="/license" replace state={{ from: location.pathname }} />;
  }

  if (!needsActivation && !isLocked && onLicensePage) {
    return <Navigate to="/" replace />;
  }

  return <>{children}</>;
}
