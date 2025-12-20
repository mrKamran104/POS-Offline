import { useAboutSettings } from '@/hooks/useAboutSettings';
import { Loader2, Building2 } from 'lucide-react';

export default function About() {
  const { settings, loading } = useAboutSettings();

  if (loading) {
    return (
      <div className="p-4 md:p-8 flex items-center justify-center min-h-[400px]">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  const hasContent = settings.logoUrl || settings.companyDescription || settings.additionalInfo;

  return (
    <div className="p-4 md:p-8 max-w-3xl mx-auto">
      {!hasContent ? (
        <div className="text-center py-16">
          <Building2 className="w-16 h-16 mx-auto text-muted-foreground mb-6" />
          <h1 className="text-2xl font-semibold text-foreground mb-2">About</h1>
          <p className="text-muted-foreground">
            No company information has been added yet.
          </p>
          <p className="text-sm text-muted-foreground mt-1">
            Contact your administrator to update this section.
          </p>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Logo */}
          {settings.logoUrl && (
            <div className="flex justify-center">
              <img 
                src={settings.logoUrl} 
                alt="Company Logo" 
                className="max-h-32 object-contain"
                onError={(e) => {
                  (e.target as HTMLImageElement).style.display = 'none';
                }}
              />
            </div>
          )}

          {/* Company Description */}
          {settings.companyDescription && (
            <div className="space-y-3">
              <h1 className="text-2xl md:text-3xl font-bold text-foreground">About Us</h1>
              <p className="text-foreground/80 whitespace-pre-wrap leading-relaxed text-base md:text-lg">
                {settings.companyDescription}
              </p>
            </div>
          )}

          {/* Additional Info */}
          {settings.additionalInfo && (
            <div className="space-y-3 pt-4 border-t border-border">
              <h2 className="text-xl font-semibold text-foreground">Additional Information</h2>
              <p className="text-foreground/80 whitespace-pre-wrap leading-relaxed">
                {settings.additionalInfo}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
