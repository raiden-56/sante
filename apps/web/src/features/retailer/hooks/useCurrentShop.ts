import { createContext, useContext } from 'react';
import type { MyShopDTO } from '../types';

export interface CurrentShopValue {
  shopId: string;
  shop: MyShopDTO;
  shops: MyShopDTO[];
  setShopId: (id: string) => void;
}

export const CurrentShopContext = createContext<CurrentShopValue | null>(null);

/** The shop selected in the switcher. Only usable inside RetailerLayout. */
export function useCurrentShop(): CurrentShopValue {
  const v = useContext(CurrentShopContext);
  if (!v) throw new Error('useCurrentShop must be used inside RetailerLayout');
  return v;
}

export const SHOP_STORAGE_KEY = 'retailer:shop';
