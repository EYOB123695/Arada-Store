import Link from "next/link";
import { Suspense } from "react";
import AccountLink from "@/components/AccountLink";
import CartLink from "@/components/CartLink";
import SearchForm from "@/components/SearchForm";
import { ThemeToggle } from "@/components/ThemeToggle";

export default function SiteHeader() {
  return (
    <header className="sticky top-0 z-40 border-b bg-background">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-md focus:bg-sign focus:px-4 focus:py-2 focus:font-semibold focus:text-sign-foreground"
      >
        Skip to content
      </a>
      <div className="shell flex flex-wrap items-center gap-x-6 gap-y-2 py-2.5">
        <Link href="/" className="flex items-baseline gap-2.5 rounded-sm">
          <span lang="am" className="font-ethiopic text-2xl font-black leading-none">
            አራዳ
          </span>
          <span className="display text-lg max-sm:sr-only">Arada Store</span>
        </Link>
        <div className="order-last w-full md:order-none md:max-w-md md:flex-1">
          <Suspense fallback={<div className="h-11 rounded-md border border-input bg-surface" />}>
            <SearchForm />
          </Suspense>
        </div>
        <nav aria-label="Main" className="ml-auto -mr-2 flex items-center">
          <ThemeToggle />
          <AccountLink />
          <CartLink />
        </nav>
      </div>
    </header>
  );
}
