import { Navigate } from 'react-router-dom';
import { AlertCircle, KeyRound, Lock, Wifi } from 'lucide-react';
import { useLicense } from '@/hooks/useLicense';
import { BrandLogo } from '@/components/BrandLogo';
import { DeveloperFooter } from '@/components/DeveloperFooter';
import { ContactDeveloperButton } from '@/components/LicenseInfoCard';
import { LicenseActivationForm } from '@/components/LicenseActivationForm';
import { BRAND } from '@/lib/branding';
import { DEVELOPER } from '@/lib/aboutMeta';
import { Badge } from '@/components/ui/badge';
import {
  formatLicenseDateTime,
  getCustomerDisplayName,
  getLicenseStatusLabel,
  getLicenseStatusVariant,
  getRemainingLabel,
  getValidationRequiredDetail,
  getValidationWarningDetail,
  hasActiveLicenseDetails,
  maskLicenseKey,
  needsDeveloperContact,
  showValidationWarning,
} from '@/lib/licenseDisplay';

export default function LicenseActivate() {
  const { status, loading, needsActivation, needsValidation, isLocked, isDesktop, device } =
    useLicense();

  if (!isDesktop) {
    return <Navigate to="/auth" replace />;
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[radial-gradient(ellipse_at_top,_hsl(var(--primary)/0.14),_transparent_55%),linear-gradient(180deg,hsl(var(--background)),hsl(210_40%_96%))]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  const showActivate = needsActivation;
  const showValidate = needsValidation;
  const showContact = status && needsDeveloperContact(status.status);
  /** Expired / locked but still has a key — allow self-serve validate or re-activate. */
  const showRecover =
    Boolean(isLocked && status?.licenseKey) && (showValidate || showContact);

  const title = showActivate
    ? 'License Activation'
    : showValidate
      ? 'Online Validation'
      : showContact
        ? 'License Issue'
        : 'License';

  const description = showActivate
    ? `Enter the license key from ${DEVELOPER.name}. One key works on multiple devices based on your plan.`
    : showValidate
      ? status
        ? getValidationRequiredDetail(status)
        : getValidationRequiredDetail({ status: 'validation_required', valid: false, locked: true })
      : status?.message ||
        `Contact ${DEVELOPER.name} for help with your ${BRAND.name} license.`;

  const TitleIcon = showActivate ? KeyRound : showValidate ? Wifi : AlertCircle;

  return (
    <div className="flex min-h-screen flex-col bg-[radial-gradient(ellipse_at_top,_hsl(var(--primary)/0.14),_transparent_55%),linear-gradient(180deg,hsl(var(--background)),hsl(210_40%_96%))]">
      <div className="flex flex-1 items-center justify-center p-4">
        <div className="w-full max-w-lg overflow-hidden rounded-md border border-primary/30 bg-card shadow-2xl shadow-primary/10">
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

          <div className="flex items-start gap-3 border-b border-primary/10 bg-primary/[0.05] px-4 py-3">
            <BrandLogo variant="mark" className="h-10 w-10 shrink-0" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
                <TitleIcon
                  className={`h-4 w-4 shrink-0 ${showContact ? 'text-destructive' : 'text-primary'}`}
                />
                {title}
              </p>
              <p className="text-[11px] text-muted-foreground mt-0.5 leading-relaxed">{description}</p>
            </div>
          </div>

          <div className="space-y-3 px-4 py-4">
            {status && status.status !== 'missing' && (
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={getLicenseStatusVariant(status.status)}>
                  {getLicenseStatusLabel(status.status)}
                </Badge>
                <span className="text-xs text-muted-foreground">{getRemainingLabel(status)}</span>
              </div>
            )}

            {status && showValidationWarning(status) && (
              <p className="rounded border border-amber-200 bg-amber-50 px-2.5 py-2 text-xs text-amber-900">
                {getValidationWarningDetail(status)}
              </p>
            )}

            {status && hasActiveLicenseDetails(status) && (
              <div className="space-y-0 rounded border border-border/70 bg-muted/30 px-2.5 py-1 text-xs">
                {getCustomerDisplayName(status) && (
                  <div className="flex justify-between gap-4 border-b border-border/60 py-1.5 last:border-0">
                    <span className="text-muted-foreground">Customer</span>
                    <span className="text-right font-medium">{getCustomerDisplayName(status)}</span>
                  </div>
                )}
                {status.licenseKey && (
                  <div className="flex justify-between gap-4 border-b border-border/60 py-1.5 last:border-0">
                    <span className="text-muted-foreground">License key</span>
                    <span
                      className="font-mono text-[10px] font-medium"
                      title="Full key is hidden. Contact support if needed."
                    >
                      {maskLicenseKey(status.licenseKey)}
                    </span>
                  </div>
                )}
                {status.planName && (
                  <div className="flex justify-between gap-4 border-b border-border/60 py-1.5 last:border-0">
                    <span className="text-muted-foreground">Plan</span>
                    <span className="capitalize font-medium">{status.planName}</span>
                  </div>
                )}
                {status.maxDevices != null && (
                  <div className="flex justify-between gap-4 border-b border-border/60 py-1.5 last:border-0">
                    <span className="text-muted-foreground">Device limit</span>
                    <span className="font-medium">{status.maxDevices}</span>
                  </div>
                )}
                {status.nextValidationAt && (
                  <div className="flex justify-between gap-4 border-b border-border/60 py-1.5 last:border-0">
                    <span className="text-muted-foreground">Check-in before</span>
                    <span className="font-medium">{formatLicenseDateTime(status.nextValidationAt)}</span>
                  </div>
                )}
                {device?.deviceId && (
                  <div className="flex justify-between gap-4 border-b border-border/60 py-1.5 last:border-0">
                    <span className="text-muted-foreground">Device ID</span>
                    <span className="max-w-[180px] truncate font-mono text-[10px]" title={device.deviceId}>
                      {device.deviceId}
                    </span>
                  </div>
                )}
              </div>
            )}

            {showActivate && <LicenseActivationForm mode="activate" />}

            {showValidate && <LicenseActivationForm mode="validate" />}

            {showContact && !showValidate && (
              <>
                <div className="rounded border border-destructive/20 bg-destructive/5 px-3 py-2.5 flex gap-2.5">
                  <AlertCircle className="h-4 w-4 shrink-0 text-destructive mt-0.5" />
                  <p className="text-xs text-muted-foreground">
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
                {status?.licenseKey ? (
                  <div className="space-y-2">
                    <p className="text-[11px] text-muted-foreground">
                      If you already renewed on the server, try validating online or re-enter your key.
                    </p>
                    <LicenseActivationForm mode="validate" />
                    <LicenseActivationForm mode="activate" />
                  </div>
                ) : (
                  <ContactDeveloperButton className="w-full h-8" />
                )}
              </>
            )}

            {showContact && showValidate && (
              <p className="text-[11px] text-muted-foreground">
                Still stuck after Validate? Re-enter your license key below or visit{' '}
                <a
                  href={DEVELOPER.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-foreground hover:text-primary"
                >
                  {DEVELOPER.label}
                </a>
                .
              </p>
            )}

            {showRecover && showValidate && !showActivate && (
              <details className="rounded border border-border/70 bg-muted/20 px-2.5 py-2">
                <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                  Re-enter license key instead
                </summary>
                <div className="mt-2">
                  <LicenseActivationForm mode="activate" compact />
                </div>
              </details>
            )}

            {!showActivate && !showValidate && !showContact && isLocked && (
              <ContactDeveloperButton className="w-full h-8" />
            )}
          </div>

          <div className="flex items-center justify-between border-t border-primary/15 bg-primary/[0.06] px-3 py-1 text-[10px] text-muted-foreground">
            <span className="font-semibold text-primary">License gate</span>
            <span>{BRAND.name}</span>
          </div>
        </div>
      </div>
      <DeveloperFooter fixed={false} />
    </div>
  );
}
