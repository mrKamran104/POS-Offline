import { cn } from '@/lib/utils';
import { BRAND, BRAND_LOGO_SRC, type BrandLogoVariant } from '@/lib/branding';

interface BrandLogoProps {
  variant?: BrandLogoVariant;
  className?: string;
  alt?: string;
}

export function BrandLogo({
  variant = 'mark',
  className,
  alt = BRAND.name,
}: BrandLogoProps) {
  return (
    <img
      src={BRAND_LOGO_SRC[variant]}
      alt={alt}
      className={cn('object-contain', className)}
      decoding="async"
    />
  );
}

interface BrandHeaderProps {
  /** Compact row (sidebar) vs full wordmark */
  layout?: 'compact' | 'wordmark';
  className?: string;
  titleClassName?: string;
  taglineClassName?: string;
  showTitle?: boolean;
  showTagline?: boolean;
}

export function BrandHeader({
  layout = 'compact',
  className,
  titleClassName,
  taglineClassName,
  showTitle = true,
  showTagline = false,
}: BrandHeaderProps) {
  if (layout === 'wordmark') {
    return (
      <div className={cn('flex justify-center', className)}>
        <BrandLogo variant="wordmark" className="h-12 w-auto max-w-[240px]" />
      </div>
    );
  }

  return (
    <div className={cn('flex items-center gap-2 min-w-0 sm:gap-2.5', className)}>
      <BrandLogo variant="mark" className="h-8 w-8 shrink-0 sm:h-9 sm:w-9" />
      {showTitle && (
        <div className="min-w-0 overflow-x-hidden py-0.5">
          <p
            className={cn(
              'truncate text-lg font-bold leading-snug tracking-tight text-primary sm:text-xl',
              titleClassName
            )}
          >
            {BRAND.name}
          </p>
          {showTagline && (
            <p
              className={cn(
                'mt-0.5 text-[11px] text-muted-foreground truncate leading-snug',
                taglineClassName
              )}
            >
              {BRAND.tagline}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
