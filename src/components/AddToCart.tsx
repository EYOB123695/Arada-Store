"use client";

import { Check, Plus } from "lucide-react";
import { useEffect, useState } from "react";
import QuantityStepper from "@/components/QuantityStepper";
import { Button } from "@/components/ui/button";
import type { Product } from "@/lib/types";
import { MAX_PER_ITEM, useCartStore } from "@/store/useCartStore";

interface AddToCartProps {
  product: Product;
  /** The small version for product lists: a plus in the corner of the photo, one item at a time. */
  compact?: boolean;
}

export default function AddToCart({ product, compact = false }: AddToCartProps) {
  const addItem = useCartStore((state) => state.addItem);
  const [quantity, setQuantity] = useState(1);
  const [addedAt, setAddedAt] = useState(0);
  const max = Math.min(product.available, MAX_PER_ITEM);

  useEffect(() => {
    if (!addedAt) return;
    const timer = setTimeout(() => setAddedAt(0), 2000);
    return () => clearTimeout(timer);
  }, [addedAt]);

  function add() {
    addItem(
      { id: String(product.id), slug: product.slug, name: product.name, priceMinor: product.priceMinor, image: product.imageUrl },
      compact ? 1 : quantity,
    );
    setAddedAt(Date.now());
  }

  // The card already says "Sold out" below the name.
  if (compact && max === 0) return null;

  return (
    <>
      {compact ? (
        <Button size="icon" className="pointer-events-auto rounded-none rounded-br-sm" onClick={add}>
          {addedAt > 0 ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {/* In a list there are many of these buttons, so each one also says its product. */}
          <span className="sr-only">Add to cart: {product.name}</span>
        </Button>
      ) : (
        <div className="flex flex-wrap gap-3">
          {max > 0 && <QuantityStepper size="lg" value={quantity} max={max} onChange={setQuantity} label={product.name} />}
          <Button size="lg" className="flex-1" disabled={max === 0} onClick={add}>
            {addedAt > 0 && <Check aria-hidden="true" />}
            {max === 0 ? "Sold out" : addedAt > 0 ? "Added" : "Add to cart"}
          </Button>
        </div>
      )}
      <span role="status" className="sr-only">
        {addedAt > 0 ? `${product.name} added to cart` : ""}
      </span>
    </>
  );
}
