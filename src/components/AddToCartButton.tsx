"use client";

import { ShoppingBag } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Product } from "@/lib/types";
import { useCartStore } from "@/store/useCartStore";

export default function AddToCartButton({ product }: { product: Product }) {
  const addItem = useCartStore((state) => state.addItem);
  const soldOut = product.available === 0;

  return (
    <Button
      size="lg"
      className="rounded-full gap-2"
      disabled={soldOut}
      onClick={() =>
        addItem({
          id: String(product.id),
          name: product.name,
          priceMinor: product.priceMinor,
          image: product.imageUrl,
        })
      }
    >
      <ShoppingBag className="h-5 w-5" />
      {soldOut ? "Sold out" : "Add to cart"}
    </Button>
  );
}
