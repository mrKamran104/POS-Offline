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

  const content = [settings.companyDescription, settings.additionalInfo]
    .filter(Boolean)
    .join('\n\n');

  const hasContent = Boolean(settings.logoUrl || content);

  return (
    <div className="flex flex-col min-h-[calc(100vh-4rem)]">
      <div className="flex-1 p-4 md:p-8 max-w-3xl mx-auto w-full">
        {!hasContent ? (
          <div className="text-center py-16">
            <Building2 className="w-16 h-16 mx-auto text-muted-foreground mb-6" />
            <h1 className="text-2xl font-semibold text-foreground mb-2">About</h1>
            <p className="text-muted-foreground">No company information has been added yet.</p>
            <p className="text-sm text-muted-foreground mt-1">Contact your administrator to update this section.</p>
          </div>
        ) : (
          <article className="space-y-8">
            {settings.logoUrl && (
              <div className="flex justify-center">
                <img
                  src={settings.logoUrl}
                  alt="Company logo"
                  className="max-h-32 object-contain"
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                  }}
                />
              </div>
            )}

            <header className="space-y-3">
              <h1 className="text-2xl md:text-3xl font-bold text-foreground">About</h1>
              {content && (
                <p className="text-foreground/80 whitespace-pre-wrap leading-relaxed text-base md:text-lg">
                  {content}
                </p>
              )}
            </header>
          </article>
        )}
      </div>

      {/* Sticky Developer Footer */}
      {settings.developerFooterHtml && (
        <footer className="sticky bottom-0 w-full bg-muted/80 backdrop-blur-sm border-t border-border py-3 px-4">
          <div 
            className="max-w-3xl mx-auto text-center text-sm text-muted-foreground"
            dangerouslySetInnerHTML={{ __html: settings.developerFooterHtml }}
          />
        </footer>
      )}
    </div>
  );
}
