import { cn } from '@/lib/utils';
import {
  BRAND_LOGO_SRC,
  getEditionBrand,
  resolveBuildEdition,
  type BrandLogoVariant,
  type EditionId,
} from '@/lib/branding';
import { useShopBrand } from '@/contexts/ShopBrandContext';

interface BrandLogoProps {
  variant?: BrandLogoVariant;
  className?: string;
  alt?: string;
  /** Override edition (defaults to build / env edition). */
  edition?: EditionId | string;
  src?: string | null;
}

export function BrandLogo({
  variant = 'mark',
  className,
  alt,
  edition,
  src,
}: BrandLogoProps) {
  const shop = useShopBrand();
  const brand = getEditionBrand(edition ?? resolveBuildEdition());
  const imageSrc = src || shop.iconDataUrl || BRAND_LOGO_SRC[variant];
  return (
    <img
      src={imageSrc}
      alt={alt ?? shop.shop?.name ?? brand.name}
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
  /** Runtime edition from appInfo / shop settings. */
  edition?: EditionId | string;
}

export function BrandHeader({
  layout = 'compact',
  className,
  titleClassName,
  taglineClassName,
  showTitle = true,
  showTagline = false,
  edition,
}: BrandHeaderProps) {
  const shop = useShopBrand();
  const brand = getEditionBrand(edition ?? resolveBuildEdition());
  const title = shop.shop?.shortName || shop.shop?.name || brand.name;
  const tagline = shop.shop?.shortTagline || shop.shop?.tagline || brand.tagline;

  if (layout === 'wordmark') {
    return (
      <div className={cn('flex justify-center', className)}>
        <BrandLogo variant="wordmark" edition={edition} className="h-12 w-auto max-w-[240px]" />
      </div>
    );
  }

  return (
    <div className={cn('flex items-center gap-2 min-w-0 sm:gap-2.5', className)}>
      <BrandLogo variant="mark" edition={edition} className="h-8 w-8 shrink-0 sm:h-9 sm:w-9" />
      {showTitle && (
        <div className="min-w-0 overflow-x-hidden py-0.5">
          <p
            className={cn(
              'truncate text-lg font-bold leading-snug tracking-tight text-primary sm:text-xl',
              titleClassName
            )}
          >
            {title}
          </p>
          {showTagline && (
            <p
              className={cn(
                'mt-0.5 text-[11px] text-muted-foreground truncate leading-snug',
                taglineClassName
              )}
            >
              {tagline}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
