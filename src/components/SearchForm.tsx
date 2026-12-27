"use client";

import { Search } from "lucide-react";
import Form from "next/form";
import { useSearchParams } from "next/navigation";
import { Input } from "@/components/ui/input";

export default function SearchForm() {
  const current = useSearchParams().get("search") ?? "";
  return (
    <Form action="/" role="search" className="relative w-full">
      <label htmlFor="site-search" className="sr-only">
        Search products
      </label>
      {/* The key resets the box when the address changes, for example after "Show everything". */}
      <Input
        key={current}
        id="site-search"
        name="search"
        type="search"
        maxLength={100}
        defaultValue={current}
        placeholder="Search coffee, bags, lamps"
        className="h-11 pr-12"
      />
      <button type="submit" aria-label="Search" className="absolute inset-y-0 right-0 grid w-11 place-content-center rounded-md">
        <Search aria-hidden="true" className="size-5" />
      </button>
    </Form>
  );
}
