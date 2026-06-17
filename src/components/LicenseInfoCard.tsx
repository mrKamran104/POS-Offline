import type { ReactNode } from 'react';
import { KeyRound, Loader2, Mail } from 'lucide-react';
import { useLicense } from '@/hooks/useLicense';
import { DEVELOPER } from '@/lib/aboutMeta';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  formatLicenseDate,
  getLicenseStatusLabel,
  getLicenseStatusVariant,
  getRemainingLabel,
  needsDeveloperContact,
} from '@/lib/licenseDisplay';

function InfoRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 py-2 border-b border-border/60 last:border-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm font-medium text-right">{value}</span>
    </div>
  );
}

function ContactDeveloperButton({ className }: { className?: string }) {
  return (
    <Button type="button" variant="default" className={className} asChild>
      <a href={DEVELOPER.url} target="_blank" rel="noopener noreferrer">
        <Mail className="w-4 h-4 mr-2" />
        Contact {DEVELOPER.name}
      </a>
    </Button>
  );
}

export function LicenseInfoCard() {
  const { status, loading, isDesktop } = useLicense();

  if (!isDesktop) {
    return null;
  }

  const showContact = status ? needsDeveloperContact(status.status) : true;
  const hasLicenseDetails = status?.expiresAt && status.status !== 'missing';

  return (
    <Card className="shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <KeyRound className="w-5 h-5 text-primary" />
          License
        </CardTitle>
        <CardDescription>Your shop subscription on this computer</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && !status ? (
          <div className="flex justify-center py-6">
            <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={getLicenseStatusVariant(status?.status ?? 'missing')}>
                {getLicenseStatusLabel(status?.status ?? 'missing')}
              </Badge>
              {status && status.status === 'valid' && (
                <span className="text-sm font-medium text-foreground">{getRemainingLabel(status)}</span>
              )}
            </div>

            {status?.status === 'grace' && (
              <p className="text-sm text-amber-800 rounded-lg border border-amber-200 bg-amber-50 p-3">
                Your license has expired. Please contact {DEVELOPER.name} before{' '}
                <strong>{formatLicenseDate(status.graceEndsAt)}</strong> to renew and avoid interruption.
              </p>
            )}

            {showContact && status?.status !== 'grace' && (
              <p className="text-sm text-muted-foreground rounded-lg bg-muted/50 p-3">
                {status?.status === 'valid'
                  ? null
                  : status?.status === 'pending'
                    ? `Your license is not active yet. It will start on ${formatLicenseDate(status.startsAt)}.`
                    : 'Please contact the developer to activate or renew your license.'}
              </p>
            )}

            {hasLicenseDetails && (
              <div className="rounded-lg border bg-muted/30 p-3 space-y-0">
                {status?.accountName && (
                  <InfoRow label="Shop" value={status.accountName} />
                )}
                <InfoRow label="Started" value={formatLicenseDate(status?.startsAt)} />
                <InfoRow label="Expires" value={formatLicenseDate(status?.expiresAt)} />
                {status?.status === 'valid' && (
                  <InfoRow
                    label="Days remaining"
                    value={
                      <span className="text-primary font-semibold">{status.daysRemaining ?? 0}</span>
                    }
                  />
                )}
                {status?.status === 'grace' && (
                  <InfoRow
                    label="Grace days left"
                    value={
                      <span className="text-amber-700 font-semibold">
                        {status.graceDaysRemaining ?? 0}
                      </span>
                    }
                  />
                )}
              </div>
            )}

            {showContact && <ContactDeveloperButton className="w-full sm:w-auto" />}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export { ContactDeveloperButton };
