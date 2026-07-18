import { Navigate } from 'react-router-dom';
import { AlertCircle, KeyRound, Wifi } from 'lucide-react';
import { useLicense } from '@/hooks/useLicense';
import { BrandLogo } from '@/components/BrandLogo';
import { DeveloperFooter } from '@/components/DeveloperFooter';
import { ContactDeveloperButton } from '@/components/LicenseInfoCard';
import { LicenseActivationForm } from '@/components/LicenseActivationForm';
import { BRAND } from '@/lib/branding';
import { DEVELOPER } from '@/lib/aboutMeta';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  formatLicenseDateTime,
  getCustomerDisplayName,
  getLicenseStatusLabel,
  getLicenseStatusVariant,
  getRemainingLabel,
  hasActiveLicenseDetails,
  needsDeveloperContact,
} from '@/lib/licenseDisplay';

export default function LicenseActivate() {
  const { status, loading, needsActivation, needsValidation, isLocked, isDesktop, device } =
    useLicense();

  if (!isDesktop) {
    return <Navigate to="/auth" replace />;
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-background to-muted">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  const showActivate = needsActivation;
  const showValidate = needsValidation;
  const showContact = status && needsDeveloperContact(status.status);

  const title = showActivate
    ? 'Activate Payilo POS'
    : showValidate
      ? 'Online validation required'
      : showContact
        ? 'License issue'
        : 'License';

  const description = showActivate
    ? `Enter the license key from ${DEVELOPER.name}. One key works on multiple devices based on your plan.`
    : showValidate
      ? status?.message ||
        'Your offline validation period ended. Connect to the internet to continue. If renewal was already approved, tap validate below.'
      : status?.message ||
        `Contact ${DEVELOPER.name} for help with your ${BRAND.name} license.`;

  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-br from-background to-muted">
      <div className="flex flex-1 items-center justify-center p-4">
        <Card className="w-full max-w-lg shadow-lg">
          <CardHeader>
            <div className="flex items-start gap-3">
              <BrandLogo variant="mark" className="h-10 w-10 shrink-0" />
              <div className="min-w-0">
                <CardTitle className="flex items-center gap-2">
                  {showActivate ? (
                    <KeyRound className="h-5 w-5 text-primary" />
                  ) : showValidate ? (
                    <Wifi className="h-5 w-5 text-primary" />
                  ) : (
                    <AlertCircle className="h-5 w-5 text-destructive" />
                  )}
                  {title}
                </CardTitle>
                <CardDescription className="mt-1">{description}</CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            {status && status.status !== 'missing' && (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={getLicenseStatusVariant(status.status)}>
                  {getLicenseStatusLabel(status.status)}
                </Badge>
                <span className="text-sm text-muted-foreground">{getRemainingLabel(status)}</span>
              </div>
            )}

            {status && hasActiveLicenseDetails(status) && (
              <div className="space-y-2 rounded-lg border bg-muted/30 p-4 text-sm">
                {getCustomerDisplayName(status) && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Customer</span>
                    <span className="text-right font-medium">{getCustomerDisplayName(status)}</span>
                  </div>
                )}
                {status.licenseKey && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">License key</span>
                    <span className="font-mono text-xs font-medium">{status.licenseKey}</span>
                  </div>
                )}
                {status.planName && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Plan</span>
                    <span className="capitalize font-medium">{status.planName}</span>
                  </div>
                )}
                {status.maxDevices != null && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Device limit</span>
                    <span className="font-medium">{status.maxDevices}</span>
                  </div>
                )}
                {status.nextValidationAt && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Validate before</span>
                    <span className="font-medium">{formatLicenseDateTime(status.nextValidationAt)}</span>
                  </div>
                )}
                {device?.deviceId && (
                  <div className="flex justify-between gap-4">
                    <span className="text-muted-foreground">Device ID</span>
                    <span className="max-w-[180px] truncate font-mono text-xs" title={device.deviceId}>
                      {device.deviceId}
                    </span>
                  </div>
                )}
              </div>
            )}

            {showActivate && <LicenseActivationForm mode="activate" />}

            {showValidate && <LicenseActivationForm mode="validate" />}

            {showContact && (
              <>
                <div className="rounded-lg border border-destructive/20 bg-destructive/5 p-4 flex gap-3">
                  <AlertCircle className="h-5 w-5 shrink-0 text-destructive mt-0.5" />
                  <p className="text-sm text-muted-foreground">
                    {status?.message || 'This device cannot activate automatically.'} Visit{' '}
                    <a
                      href={DEVELOPER.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-foreground hover:text-primary"
                    >
                      {DEVELOPER.label}
                    </a>{' '}
                    for device transfer or support.
                  </p>
                </div>
                <ContactDeveloperButton className="w-full" />
              </>
            )}

            {!showActivate && !showValidate && !showContact && isLocked && (
              <ContactDeveloperButton className="w-full" />
            )}
          </CardContent>
        </Card>
      </div>
      <DeveloperFooter fixed={false} />
    </div>
  );
}
