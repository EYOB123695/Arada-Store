import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import AddToCartButton from "@/components/AddToCartButton";
import Footer from "@/components/Footer";
import Navbar from "@/components/Navbar";
import ProductGrid from "@/components/ProductGrid";
import { getProduct, getProducts } from "@/lib/catalogue";
import { formatMoney } from "@/lib/money";

interface ProductPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const product = await getProduct((await params).slug);
  return product ? { title: product.name, description: product.description } : {};
}

export default async function ProductPage({ params }: ProductPageProps) {
  const product = await getProduct((await params).slug);
  if (!product) notFound();

  const sameCategory = await getProducts({ category: product.category.slug, limit: 5 });
  const related = sameCategory.items.filter((item) => item.id !== product.id).slice(0, 4);

  return (
    <div className="min-h-screen flex flex-col">
      <Navbar />
      <main className="flex-1">
        <div className="container mx-auto px-4 md:px-8 py-8 grid md:grid-cols-2 gap-10">
          <div className="relative aspect-square rounded-3xl overflow-hidden bg-muted">
            <Image
              src={product.imageUrl}
              alt={product.imageAlt}
              fill
              preload
              sizes="(min-width: 768px) 50vw, 100vw"
              className="object-cover"
            />
          </div>
          <div className="space-y-5 self-center">
            <Link href={`/?category=${product.category.slug}`} className="text-sm text-muted-foreground hover:underline">
              {product.category.name}
            </Link>
            <h1 className="text-3xl md:text-4xl font-bold">{product.name}</h1>
            <p className="text-2xl font-semibold">{formatMoney(product.priceMinor)}</p>
            <p className="text-muted-foreground max-w-prose">{product.description}</p>
            <p className="text-sm">{product.available > 0 ? `${product.available} in stock` : "Out of stock"}</p>
            <AddToCartButton product={product} />
          </div>
        </div>
        {related.length > 0 && <ProductGrid products={related} />}
      </main>
      <Footer />
    </div>
  );
}
