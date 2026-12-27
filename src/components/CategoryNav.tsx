import Link from "next/link";
import { cn } from "@/lib/utils";
import type { Category } from "@/lib/types";

interface CategoryNavProps {
  categories: Category[];
  selected: string;
}

export default function CategoryNav({ categories, selected }: CategoryNavProps) {
  const total = categories.reduce((sum, category) => sum + category.productCount, 0);
  const links = [
    { slug: "", name: "Everything", count: total },
    ...categories.map(({ slug, name, productCount }) => ({ slug, name, count: productCount })),
  ];
  return (
    <nav aria-label="Categories" className="-mx-1 overflow-x-auto px-1 py-1">
      <ul className="flex gap-x-7">
        {links.map(({ slug, name, count }) => (
          <li key={slug}>
            <Link
              href={slug ? `/?category=${slug}` : "/#products"}
              aria-current={slug === selected ? "page" : undefined}
              className={cn(
                "flex h-11 items-center gap-1.5 whitespace-nowrap border-b-4 border-transparent font-semibold text-muted-foreground hover:text-foreground",
                slug === selected && "border-sign text-foreground",
              )}
            >
              {name}
              <span className="text-sm font-normal tabular-nums">{count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
