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

function normalizeBrand(next: ShopBrandState | null | undefined): ShopBrandState {
  if (!next || typeof next !== 'object') return EMPTY_SHOP_BRAND;
  return {
    locked: Boolean(next.locked && next.shop?.name),
    shop: next.shop || null,
    iconDataUrl: next.iconDataUrl || null,
    app: next.app?.name ? next.app : null,
    appIconDataUrl: next.appIconDataUrl || null,
    error: next.error || null,
    source: next.source || null,
    print: next.print || null,
  };
}

export function ShopBrandProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ShopBrandState>(EMPTY_SHOP_BRAND);

  const load = useCallback(async () => {
    try {
      if (isDesktopApp() && window.electronAPI?.getShopBrand) {
        const next = await window.electronAPI.getShopBrand();
        const normalized = normalizeBrand(next);
        setCachedShopBrand(normalized);
        setState(normalized);
        return;
      }
      if (import.meta.env.DEV) {
        const res = await fetch('/__shop-brand');
        const next = (await res.json()) as ShopBrandState;
        const normalized = normalizeBrand(next);
        setCachedShopBrand(normalized);
        setState(normalized);
        return;
      }
    } catch {
      /* fall through */
    }
    setCachedShopBrand(EMPTY_SHOP_BRAND);
    setState(EMPTY_SHOP_BRAND);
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
