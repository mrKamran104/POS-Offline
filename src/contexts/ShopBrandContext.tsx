import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { isDesktopApp } from '@/lib/isDesktop';
import {
  EMPTY_SHOP_BRAND,
  setCachedShopBrand,
  type ShopBrandState,
} from '@/lib/shopBrand';

const ShopBrandContext = createContext<ShopBrandState>(EMPTY_SHOP_BRAND);

export function ShopBrandProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ShopBrandState>(EMPTY_SHOP_BRAND);

  const load = useCallback(async () => {
    if (!isDesktopApp() || !window.electronAPI?.getShopBrand) {
      setCachedShopBrand(EMPTY_SHOP_BRAND);
      setState(EMPTY_SHOP_BRAND);
      return;
    }
    try {
      const next = await window.electronAPI.getShopBrand();
      const normalized: ShopBrandState = {
        locked: Boolean(next?.locked && next.shop?.name),
        shop: next?.shop || null,
        iconDataUrl: next?.iconDataUrl || null,
        error: next?.error || null,
      };
      setCachedShopBrand(normalized);
      setState(normalized);
    } catch {
      setCachedShopBrand(EMPTY_SHOP_BRAND);
      setState(EMPTY_SHOP_BRAND);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const value = useMemo(() => state, [state]);
  return <ShopBrandContext.Provider value={value}>{children}</ShopBrandContext.Provider>;
}

export function useShopBrand(): ShopBrandState {
  return useContext(ShopBrandContext);
}
