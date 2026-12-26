import Navbar from "@/components/Navbar";
import HeroBanner from "@/components/HeroBanner";
import CategoryBar from "@/components/categoryBar";
import ProductGrid from "@/components/ProductGrid";
import Footer from "@/components/Footer";

import { getCategories, getProducts } from "@/lib/catalogue";

interface HomePageProps {
  searchParams: Promise<{
    search?: string;
    category?: string;
  }>;
}

export default async function HomePage({searchParams}: HomePageProps) {

  const { search = "", category = "" } = await searchParams;
  const [categories, products] = await Promise.all([
    getCategories(),
    getProducts({ search: search.trim(), category }),
  ]);

  return (
    <div className="min-h-screen flex flex-col bg-white dark:bg-gray-950 text-gray-900 dark:text-white transition-colors">
      <Navbar />
      <main className="flex-1">
        <HeroBanner />
        <CategoryBar
          categories={categories}
          selectedSlug={category || null}
        />
        <ProductGrid products={products.items} />
      </main>
      <Footer />
    </div>
  );
}




