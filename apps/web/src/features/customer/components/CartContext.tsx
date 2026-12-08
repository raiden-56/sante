import { createContext, useContext, type ReactNode } from 'react';
import { useCustomerCart } from '../hooks';

type CartState = ReturnType<typeof useCustomerCart>;

const CartContext = createContext<CartState | null>(null);

/** One cart subscription for the whole storefront (product cards, badge, drawer, pages). */
export function CartProvider({ children }: { children: ReactNode }) {
  const cart = useCustomerCart();
  return <CartContext.Provider value={cart}>{children}</CartContext.Provider>;
}

export function useCart(): CartState {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside <CartProvider> (CustomerLayout)');
  return ctx;
}
