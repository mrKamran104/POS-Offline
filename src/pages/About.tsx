import { useAboutSettings } from '@/hooks/useAboutSettings';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2, Info, Building2 } from 'lucide-react';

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
    <div className="p-4 md:p-8 max-w-4xl mx-auto">
      <div className="mb-6 md:mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
            <Info className="w-5 h-5 text-primary" />
          </div>
          <div>
            <h1 className="text-2xl md:text-3xl font-bold text-foreground">About</h1>
            <p className="text-muted-foreground">Information about this POS system</p>
          </div>
        </div>
      </div>

      {!hasContent ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Building2 className="w-12 h-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground">
              No company information has been added yet.
            </p>
            <p className="text-sm text-muted-foreground mt-1">
              Contact your administrator to update this section.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {/* Logo */}
          {settings.logoUrl && (
            <Card>
              <CardContent className="py-8 flex justify-center">
                <img 
                  src={settings.logoUrl} 
                  alt="Company Logo" 
                  className="max-h-40 object-contain"
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                  }}
                />
              </CardContent>
            </Card>
          )}

          {/* Company Description */}
          {settings.companyDescription && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Building2 className="w-5 h-5" />
                  About Us
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-foreground whitespace-pre-wrap leading-relaxed">
                  {settings.companyDescription}
                </p>
              </CardContent>
            </Card>
          )}

          {/* Additional Info */}
          {settings.additionalInfo && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Info className="w-5 h-5" />
                  Additional Information
                </CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-foreground whitespace-pre-wrap leading-relaxed">
                  {settings.additionalInfo}
                </p>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
