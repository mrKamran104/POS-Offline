import { Navigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import { useLicense } from '@/hooks/useLicense';
import { BrandLogo } from '@/components/BrandLogo';
import { DeveloperFooter } from '@/components/DeveloperFooter';
import { ContactDeveloperButton } from '@/components/LicenseInfoCard';
import { BRAND } from '@/lib/branding';
import { DEVELOPER } from '@/lib/aboutMeta';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  formatLicenseDate,
  getLicenseStatusLabel,
  getLicenseStatusVariant,
  getRemainingLabel,
} from '@/lib/licenseDisplay';

export default function LicenseActivate() {
  const { status, isLocked, isDesktop } = useLicense();

  if (!isDesktop) {
    return <Navigate to="/auth" replace />;
  }

  const title =
    status?.status === 'grace'
      ? 'License renewal needed'
      : status?.status === 'pending'
        ? 'License not started yet'
        : isLocked
          ? 'License expired'
          : 'License required';

  const description =
    status?.status === 'grace'
      ? `Your license expired but you still have a short grace period. Contact ${DEVELOPER.name} to renew before access is blocked.`
      : status?.status === 'pending'
        ? `Your license will become active on ${formatLicenseDate(status.startsAt)}.`
        : `Please contact ${DEVELOPER.name} to activate or renew your ${BRAND.name} license for this shop.`;

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-background to-muted">
      <div className="flex-1 flex items-center justify-center p-4">
        <Card className="w-full max-w-lg">
          <CardHeader>
            <div className="flex items-center gap-3">
              <BrandLogo variant="mark" className="h-10 w-10" />
              <div>
                <CardTitle>{title}</CardTitle>
                <CardDescription>{description}</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            {status && status.status !== 'missing' && (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={getLicenseStatusVariant(status.status)}>
                  {getLicenseStatusLabel(status.status)}
                </Badge>
                {status.status !== 'invalid' && (
                  <span className="text-sm text-muted-foreground">{getRemainingLabel(status)}</span>
                )}
              </div>
            )}

            {status?.expiresAt && status.status !== 'missing' && status.status !== 'invalid' && (
              <div className="rounded-lg border bg-muted/30 p-4 space-y-2 text-sm">
                {status.accountName && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Shop</span>
                    <span className="font-medium text-right">{status.accountName}</span>
                  </div>
                )}
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Started</span>
                  <span className="font-medium">{formatLicenseDate(status.startsAt)}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Expires</span>
                  <span className="font-medium">{formatLicenseDate(status.expiresAt)}</span>
                </div>
                {status.status === 'grace' && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Grace days left</span>
                    <span className="font-medium text-amber-700">{status.graceDaysRemaining ?? 0}</span>
                  </div>
                )}
              </div>
            )}

            <div className="rounded-lg border border-primary/20 bg-primary/5 p-4 flex gap-3">
              <AlertCircle className="w-5 h-5 text-primary shrink-0 mt-0.5" />
              <p className="text-sm text-muted-foreground">
                {DEVELOPER.name} will help you activate or renew this license. Visit{' '}
                <a
                  href={DEVELOPER.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-foreground hover:text-primary"
                >
                  {DEVELOPER.label}
                </a>{' '}
                or use the button below.
              </p>
            </div>

            <ContactDeveloperButton className="w-full" />
          </CardContent>
        </Card>
      </div>
      <DeveloperFooter fixed={false} />
    </div>
  );
}
