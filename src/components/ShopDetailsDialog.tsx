import { useShopBrand } from '@/contexts/ShopBrandContext';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Mail, MapPin, Phone, Store } from 'lucide-react';

/** Title-bar control: Payilo About stays intact; shop identity opens in a dialog. */
export function ShopDetailsDialog() {
  const { shop, iconDataUrl } = useShopBrand();

  if (!shop?.name) return null;

  const contacts = [
    shop.phone
      ? { key: 'phone', icon: Phone, label: 'Phone', text: shop.phone, href: `tel:${shop.phone.replace(/\s+/g, '')}` }
      : null,
    shop.email
      ? { key: 'email', icon: Mail, label: 'Email', text: shop.email, href: `mailto:${shop.email}` }
      : null,
    shop.address
      ? { key: 'address', icon: MapPin, label: 'Address', text: shop.address, href: null }
      : null,
  ].filter(Boolean) as {
    key: string;
    icon: typeof Phone;
    label: string;
    text: string;
    href: string | null;
  }[];

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="h-8">
          <Store className="mr-1.5 h-3.5 w-3.5" />
          Shop details
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Shop details</DialogTitle>
          <DialogDescription>How this shop appears on receipts and reports.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col items-center text-center px-1 py-2">
          {iconDataUrl ? (
            <div className="flex h-20 w-20 items-center justify-center rounded-xl border border-border bg-background p-1.5">
              <img src={iconDataUrl} alt="" className="h-full w-full object-contain" />
            </div>
          ) : (
            <div className="flex h-20 w-20 items-center justify-center rounded-xl border border-primary/20 bg-primary/10 text-primary">
              <Store className="h-8 w-8" />
            </div>
          )}
          <p className="mt-3 text-lg font-black tracking-tight text-foreground">{shop.name}</p>
          {shop.tagline ? (
            <p className="mt-0.5 text-sm text-muted-foreground">{shop.tagline}</p>
          ) : null}
        </div>
        {contacts.length > 0 ? (
          <ul className="space-y-2 border-t border-border/70 pt-3">
            {contacts.map((item) => {
              const Icon = item.icon;
              const value = item.href ? (
                <a href={item.href} className="font-medium text-foreground hover:text-primary hover:underline">
                  {item.text}
                </a>
              ) : (
                <span className="font-medium text-foreground leading-snug">{item.text}</span>
              );
              return (
                <li key={item.key} className="flex items-start gap-2.5 text-xs">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-primary/20 bg-primary/10 text-primary">
                    <Icon className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {item.label}
                    </p>
                    {value}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
