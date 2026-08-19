import type { ReactNode } from 'react';
import { useState } from 'react';
import { Loader2, Mail, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLicense } from '@/hooks/useLicense';
import { useToast } from '@/hooks/use-toast';
import { DEVELOPER } from '@/lib/aboutMeta';
import { LicenseActivationForm } from '@/components/LicenseActivationForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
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

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-border/60 py-1.5 last:border-0 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-[11px] text-muted-foreground">{label}</span>
      <span className="text-xs font-medium sm:text-right">{value}</span>
    </div>
  );
}

function ContactDeveloperButton({ className }: { className?: string }) {
  return (
    <Button type="button" variant="default" size="sm" className={className} asChild>
      <a href={DEVELOPER.url} target="_blank" rel="noopener noreferrer">
        <Mail className="mr-1.5 h-3.5 w-3.5" />
        Contact {DEVELOPER.name}
      </a>
    </Button>
  );
}

export function LicenseInfoCard() {
  const { status, device, loading, isDesktop, refresh, checkLicense, needsActivation, needsValidation } =
    useLicense();
  const { toast } = useToast();
  const [checking, setChecking] = useState(false);

  if (!isDesktop) {
    return null;
  }

  const showContact = status ? needsDeveloperContact(status.status) : false;
  const showDetails = status ? hasActiveLicenseDetails(status) : false;

  const handleCheckLicense = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const result = await checkLicense();
      const next = result.status;

      if (next?.locked) {
        toast({
          title: 'License locked',
          description:
            result.message ||
            next.message ||
            'This device is no longer authorized. Contact support.',
          variant: 'destructive',
        });
        return;
      }

      if (result.source === 'online') {
        toast({
          title: 'License verified online',
          description: result.message || next?.message || getLicenseStatusLabel(next?.status ?? 'valid'),
        });
        return;
      }

      toast({
        title: 'Showing local license status',
        description:
          result.message ||
          next?.message ||
          'Could not reach the license server. Status below is from this computer.',
      });
    } catch {
      toast({
        title: 'License check failed',
        description: 'Could not read license status.',
        variant: 'destructive',
      });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="rounded-md border border-border bg-card overflow-hidden">
      <div className="border-b border-primary/15 bg-primary/[0.06] px-3 py-1.5">
        <h2 className="text-xs font-bold uppercase tracking-wide text-primary">License</h2>
      </div>
      <div className="p-3 space-y-3">
        <p className="text-[10px] text-muted-foreground -mt-0.5">
          Commercial license for this computer
        </p>

        {loading && !status ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={getLicenseStatusVariant(status?.status ?? 'missing')}>
                {getLicenseStatusLabel(status?.status ?? 'missing')}
              </Badge>
              {status && (
                <span className="text-xs font-medium text-foreground">{getRemainingLabel(status)}</span>
              )}
            </div>

            {status?.status === 'valid' && !showValidationWarning(status) && status.message && (
              <p className="rounded border border-primary/20 bg-primary/5 px-2 py-1.5 text-xs text-muted-foreground">
                {status.message}
              </p>
            )}

            {status && showValidationWarning(status) && (
              <p className="rounded border border-amber-200 bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                {getValidationWarningDetail(status)}
              </p>
            )}

            {needsValidation && status && (
              <p className="rounded border border-destructive/30 bg-destructive/5 px-2 py-1.5 text-xs text-destructive">
                {getValidationRequiredDetail(status)}
              </p>
            )}

            {showContact && (
              <p className="rounded border border-border/70 bg-muted/40 px-2 py-1.5 text-xs text-muted-foreground">
                {status?.message || 'Contact the developer for license support.'}
              </p>
            )}

            {showDetails && status && (
              <div className="space-y-0 rounded border border-border/70 bg-muted/30 px-2.5 py-1">
                {getCustomerDisplayName(status) && (
                  <InfoRow label="Customer" value={getCustomerDisplayName(status)!} />
                )}
                {status.licenseKey && (
                  <InfoRow
                    label="License key"
                    value={
                      <span className="font-mono text-[10px]" title="Full key is hidden. Contact support if needed.">
                        {maskLicenseKey(status.licenseKey)}
                      </span>
                    }
                  />
                )}
                {status.planName && (
                  <InfoRow label="Plan" value={<span className="capitalize">{status.planName}</span>} />
                )}
                {status.maxDevices != null && (
                  <InfoRow
                    label="PCs allowed"
                    value={
                      <span>
                        {status.maxDevices} (this shop: main PC + extra tills)
                      </span>
                    }
                  />
                )}
                {status.nextValidationAt && (
                  <InfoRow
                    label="Check-in before"
                    value={formatLicenseDateTime(status.nextValidationAt)}
                  />
                )}
                {status.daysRemaining != null && status.status === 'valid' && (
                  <InfoRow
                    label="Days until check-in"
                    value={<span className="font-semibold text-primary">{status.daysRemaining}</span>}
                  />
                )}
                {device?.deviceId && (
                  <InfoRow
                    label="Device ID"
                    value={
                      <span className="max-w-[200px] truncate font-mono text-[10px]" title={device.deviceId}>
                        {device.deviceId}
                      </span>
                    }
                  />
                )}
              </div>
            )}

            {needsActivation && (
              <div className="space-y-2 rounded border border-dashed border-border px-2.5 py-2">
                <p className="text-xs font-medium">Activate with license key</p>
                <LicenseActivationForm mode="activate" compact onSuccess={refresh} />
              </div>
            )}

            {needsValidation && (
              <LicenseActivationForm mode="validate" compact onSuccess={refresh} />
            )}

            <div className="flex flex-wrap gap-1.5">
              {showContact && <ContactDeveloperButton className="h-8" />}
              {!needsActivation && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8"
                  disabled={checking || loading}
                  onClick={() => void handleCheckLicense()}
                >
                  {checking ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Check license
                </Button>
              )}
              {(needsActivation || needsValidation) && (
                <Button type="button" variant="outline" size="sm" className="h-8" asChild>
                  <Link to="/license">Open license page</Link>
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export { ContactDeveloperButton };
