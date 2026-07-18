import type { ReactNode } from 'react';
import { KeyRound, Loader2, Mail, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useLicense } from '@/hooks/useLicense';
import { DEVELOPER } from '@/lib/aboutMeta';
import { LicenseActivationForm } from '@/components/LicenseActivationForm';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  formatLicenseDateTime,
  getCustomerDisplayName,
  getLicenseStatusLabel,
  getLicenseStatusVariant,
  getRemainingLabel,
  hasActiveLicenseDetails,
  needsDeveloperContact,
  needsOnlineValidation,
} from '@/lib/licenseDisplay';

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 border-b border-border/60 py-2 last:border-0 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm font-medium sm:text-right">{value}</span>
    </div>
  );
}

function ContactDeveloperButton({ className }: { className?: string }) {
  return (
    <Button type="button" variant="default" className={className} asChild>
      <a href={DEVELOPER.url} target="_blank" rel="noopener noreferrer">
        <Mail className="mr-2 h-4 w-4" />
        Contact {DEVELOPER.name}
      </a>
    </Button>
  );
}

export function LicenseInfoCard() {
  const { status, device, loading, isDesktop, refresh, needsActivation, needsValidation } =
    useLicense();

  if (!isDesktop) {
    return null;
  }

  const showContact = status ? needsDeveloperContact(status.status) : false;
  const showDetails = status ? hasActiveLicenseDetails(status) : false;

  return (
    <Card className="shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="h-5 w-5 text-primary" />
          License
        </CardTitle>
        <CardDescription>Commercial license for this computer</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && !status ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={getLicenseStatusVariant(status?.status ?? 'missing')}>
                {getLicenseStatusLabel(status?.status ?? 'missing')}
              </Badge>
              {status && (
                <span className="text-sm font-medium text-foreground">{getRemainingLabel(status)}</span>
              )}
            </div>

            {status?.status === 'valid' && status.message && (
              <p className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm text-muted-foreground">
                {status.message}
              </p>
            )}

            {needsValidation && status && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                {status.message || 'Online validation is required to continue using Payilo POS.'}
              </p>
            )}

            {showContact && (
              <p className="rounded-lg bg-muted/50 p-3 text-sm text-muted-foreground">
                {status?.message || 'Contact the developer for license support.'}
              </p>
            )}

            {showDetails && status && (
              <div className="space-y-0 rounded-lg border bg-muted/30 p-3">
                {getCustomerDisplayName(status) && (
                  <InfoRow label="Customer" value={getCustomerDisplayName(status)!} />
                )}
                {status.licenseKey && (
                  <InfoRow
                    label="License key"
                    value={<span className="font-mono text-xs">{status.licenseKey}</span>}
                  />
                )}
                {status.planName && (
                  <InfoRow label="Plan" value={<span className="capitalize">{status.planName}</span>} />
                )}
                {status.maxDevices != null && (
                  <InfoRow label="Device limit" value={status.maxDevices} />
                )}
                {status.nextValidationAt && (
                  <InfoRow
                    label="Validate before"
                    value={formatLicenseDateTime(status.nextValidationAt)}
                  />
                )}
                {status.daysRemaining != null && status.status === 'valid' && (
                  <InfoRow
                    label="Days until validation"
                    value={<span className="font-semibold text-primary">{status.daysRemaining}</span>}
                  />
                )}
                {device?.deviceId && (
                  <InfoRow
                    label="Device ID"
                    value={
                      <span className="max-w-[200px] truncate font-mono text-xs" title={device.deviceId}>
                        {device.deviceId}
                      </span>
                    }
                  />
                )}
              </div>
            )}

            {needsActivation && (
              <div className="space-y-3 rounded-lg border border-dashed p-4">
                <p className="text-sm font-medium">Activate with license key</p>
                <LicenseActivationForm mode="activate" compact onSuccess={refresh} />
              </div>
            )}

            {needsValidation && (
              <LicenseActivationForm mode="validate" compact onSuccess={refresh} />
            )}

            <div className="flex flex-wrap gap-2">
              {showContact && <ContactDeveloperButton className="sm:w-auto" />}
              {!needsActivation && (
                <Button type="button" variant="outline" size="sm" onClick={() => refresh()}>
                  <RefreshCw className="mr-2 h-3.5 w-3.5" />
                  Refresh status
                </Button>
              )}
              {(needsActivation || needsValidation) && (
                <Button type="button" variant="outline" size="sm" asChild>
                  <Link to="/license">Open license page</Link>
                </Button>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

export { ContactDeveloperButton };
