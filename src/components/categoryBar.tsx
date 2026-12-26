import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { Category } from "@/lib/types";

interface CategoryBarProps {
  categories: Category[];
  selectedSlug?: string | null;
}

export default function CategoryBar({ categories, selectedSlug = null }: CategoryBarProps) {
  const links = [
    { slug: null, name: "All Products", href: "/" },
    ...categories.map(({ slug, name }) => ({ slug, name, href: `/?category=${slug}` })),
  ];

  return (
    <section id="categories" className="py-8 border-b border-gray-200/50 dark:border-gray-800">
      <div className="container px-4 md:px-8 mx-auto">
        <h2 className="text-xl font-bold tracking-tight mb-4">Browse by Category</h2>
        <nav aria-label="Categories" className="flex items-center gap-3 overflow-x-auto pb-2">
          {links.map(({ slug, name, href }) => (
            <Button key={href} asChild variant={slug === selectedSlug ? "default" : "outline"} className="rounded-full shrink-0">
              <Link href={href} aria-current={slug === selectedSlug ? "page" : undefined}>
                {name}
              </Link>
            </Button>
          ))}
        </nav>
      </div>
    </section>
  );
}
