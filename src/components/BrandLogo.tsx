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
  showTitle?: boolean;
}

export function BrandHeader({
  layout = 'compact',
  className,
  titleClassName,
  showTitle = true,
}: BrandHeaderProps) {
  if (layout === 'wordmark') {
    return (
      <div className={cn('flex justify-center', className)}>
        <BrandLogo variant="wordmark" className="h-12 w-auto max-w-[240px]" />
      </div>
    );
  }

  return (
    <div className={cn('flex items-center gap-2 min-w-0', className)}>
      <BrandLogo variant="mark" className="h-8 w-8 shrink-0" />
      {showTitle && (
        <span className={cn('font-bold tracking-tight truncate text-primary', titleClassName)}>
          {BRAND.name}
        </span>
      )}
    </div>
  );
}
