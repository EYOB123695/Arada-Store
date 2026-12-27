import { useSyncExternalStore } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

export const MAX_PER_ITEM = 20;

export interface CartItem {
  id: string;
  slug: string;
  name: string;
  /** Price in santim when the item was added. */
  priceMinor: number;
  image: string;
  quantity: number;
}

interface CartStore {
  items: CartItem[];
  addItem: (item: Omit<CartItem, "quantity">, quantity?: number) => void;
  removeItem: (id: string) => void;
  updateQuantity: (id: string, quantity: number) => void;
  clearCart: () => void;
}

const clamp = (quantity: number) => Math.max(1, Math.min(quantity, MAX_PER_ITEM));

export const useCartStore = create<CartStore>()(
  persist(
    (set) => ({
      items: [],
      addItem: (item, quantity = 1) =>
        set(({ items }) => {
          const existing = items.find(({ id }) => id === item.id);
          if (!existing) return { items: [...items, { ...item, quantity: clamp(quantity) }] };
          return {
            items: items.map((line) =>
              line.id === item.id ? { ...line, ...item, quantity: clamp(line.quantity + quantity) } : line,
            ),
          };
        }),
      removeItem: (id) => set(({ items }) => ({ items: items.filter((item) => item.id !== id) })),
      updateQuantity: (id, quantity) =>
        set(({ items }) => ({
          items: items.map((item) => (item.id === id ? { ...item, quantity: clamp(quantity) } : item)),
        })),
      clearCart: () => set({ items: [] }),
    }),
    {
      // Carts saved under the older names held demo products and dollar prices, so they must not come back.
      name: "arada-cart-v3",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);

export const cartTotal = (items: CartItem[]) => items.reduce((sum, item) => sum + item.priceMinor * item.quantity, 0);

/**
 * The cart as saved in this browser, or null while the server-rendered page is still waking up.
 * The server cannot see the cart, so guessing "empty" would flash the wrong page.
 */
export function useCartItems(): CartItem[] | null {
  return useSyncExternalStore<CartItem[] | null>(
    useCartStore.subscribe,
    () => useCartStore.getState().items,
    () => null,
  );
}

export function useCartCount(): number {
  return (useCartItems() ?? []).reduce((sum, item) => sum + item.quantity, 0);
}
