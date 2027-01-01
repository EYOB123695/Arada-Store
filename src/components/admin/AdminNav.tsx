import Link from "next/link";
import { cn } from "@/lib/utils";

const pages = [
  { href: "/admin/orders", label: "Orders" },
  { href: "/admin/stock", label: "Stock" },
  { href: "/admin/sales", label: "Sales" },
  { href: "/admin/events", label: "Events" },
] as const;

export default function AdminNav({ current }: { current: (typeof pages)[number]["href"] }) {
  return (
    <nav aria-label="Shop team" className="flex gap-7 border-b">
      {pages.map(({ href, label }) => (
        <Link
          key={href}
          href={href}
          aria-current={href === current ? "page" : undefined}
          className={cn("flex h-12 items-center border-b-4 border-transparent font-semibold text-muted-foreground hover:text-foreground", href === current && "border-sign text-foreground")}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
