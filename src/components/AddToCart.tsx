"use client";

import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import QuantityStepper from "@/components/QuantityStepper";
import { Button } from "@/components/ui/button";
import type { Product } from "@/lib/types";
import { MAX_PER_ITEM, useCartStore } from "@/store/useCartStore";

interface AddToCartProps {
  product: Product;
  /** The small version for product lists: one button, one item at a time. */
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

  const button = (
    <Button
      variant={compact ? "outline" : "default"}
      size={compact ? "default" : "lg"}
      className={compact ? "w-full px-3" : "flex-1"}
      disabled={max === 0}
      onClick={add}
    >
      {addedAt > 0 && <Check aria-hidden="true" />}
      {max === 0 ? "Sold out" : addedAt > 0 ? "Added" : "Add to cart"}
      {/* In a list there are many of these buttons, so each one also says its product. */}
      {compact && <span className="sr-only">: {product.name}</span>}
    </Button>
  );

  return (
    <>
      {compact ? (
        button
      ) : (
        <div className="flex flex-wrap gap-3">
          {max > 0 && <QuantityStepper size="lg" value={quantity} max={max} onChange={setQuantity} label={product.name} />}
          {button}
        </div>
      )}
      <span role="status" className="sr-only">
        {addedAt > 0 ? `${product.name} added to cart` : ""}
      </span>
    </>
  );
}
