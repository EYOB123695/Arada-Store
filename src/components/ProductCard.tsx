"use client";

import Link from "next/link";
import { ShoppingCart, Eye } from "lucide-react";
import { Product } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { useCartStore } from "@/store/useCartStore";


interface ProductCardProps {
  product: Product;
}

export default function ProductCard({ product }: ProductCardProps) {
  const mainImage = product.imageUrl;
  const addItem = useCartStore((state) => state.addItem);

  return (
    <div className="group relative bg-white dark:bg-gray-900 rounded-2xl border border-gray-100 dark:border-gray-800 shadow-sm hover:shadow-xl transition-all duration-300 overflow-hidden flex flex-col justify-between">
      {/* Product Image Container */}
      <div className="relative aspect-square w-full overflow-hidden bg-gray-100 dark:bg-gray-800">
        <Link href={`/products/${product.slug}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={mainImage}
            alt={product.name}
            className="h-full w-full object-cover object-center group-hover:scale-105 transition-transform duration-500 cursor-pointer"
          />
        </Link>

        {/* Category Badge Over Image */}
        <span className="absolute top-3 left-3 bg-white/90 dark:bg-gray-900/90 backdrop-blur text-gray-800 dark:text-gray-200 text-xs font-semibold px-2.5 py-1 rounded-full border border-gray-200/50 dark:border-gray-700/50 shadow-sm">
          {product.category.name}
        </span>

        {/* Quick View Button */}
        <Link
          href={`/products/${product.slug}`}
          className="absolute top-3 right-3 bg-white/90 dark:bg-gray-900/90 backdrop-blur text-gray-700 dark:text-gray-200 hover:text-indigo-600 dark:hover:text-indigo-400 p-2 rounded-full shadow-md opacity-0 group-hover:opacity-100 transition-opacity duration-300"
        >
          <Eye className="h-4 w-4" />
        </Link>
      </div>

      {/* Product Information Body */}
      <div className="p-5 flex flex-col flex-1 justify-between gap-4">
        <div className="space-y-2">

          {/* Product Title */}
          <Link href={`/products/${product.slug}`}>
            <h3 className="font-semibold text-gray-900 dark:text-white text-base line-clamp-1 hover:text-indigo-600 dark:hover:text-indigo-400 transition-colors">
              {product.name}
            </h3>
          </Link>

          {/* Product Description */}
          <p className="text-xs text-gray-500 dark:text-gray-400 line-clamp-2 leading-relaxed">
            {product.description}
          </p>
        </div>

        {/* Price and Add to Cart Row */}
        <div className="flex items-center justify-between pt-2 border-t border-gray-50 dark:border-gray-800">
          <div className="flex flex-col">
            <span className="text-xs text-gray-400 dark:text-gray-500 uppercase font-medium">Price</span>
            <span className="text-lg font-bold text-gray-900 dark:text-white">{formatMoney(product.priceMinor)}</span>
          </div>

          <Button
            onClick={() =>
              addItem({
                id: String(product.id),
                name: product.name,
                priceMinor: product.priceMinor,
                image: product.imageUrl,
              })
            }
            size="sm"
            className="rounded-full gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white"
          >
            <ShoppingCart className="h-4 w-4" />
            <span>Add</span>
          </Button>

        </div>
      </div>
    </div>
  );
}
