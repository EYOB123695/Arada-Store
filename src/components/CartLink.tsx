"use client";

import { ShoppingBag } from "lucide-react";
import Link from "next/link";
import { useCartCount } from "@/store/useCartStore";

export default function CartLink() {
  const count = useCartCount();
  return (
    <Link href="/cart" className="relative inline-flex h-11 items-center gap-2 rounded-md px-3 font-semibold hover:bg-muted">
      <ShoppingBag aria-hidden="true" className="size-5" />
      <span className="max-sm:sr-only">Cart</span>
      {count > 0 && (
        <span className="grid h-6 min-w-6 place-content-center rounded-full bg-sign px-1.5 text-sm font-bold text-sign-foreground tabular-nums">
          {count}
          <span className="sr-only"> {count === 1 ? "item" : "items"}</span>
        </span>
      )}
    </Link>
  );
}
