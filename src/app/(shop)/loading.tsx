import { ProductGridSkeleton } from "@/components/ProductGrid";

export default function Loading() {
  return (
    <div className="shell pt-12 md:pt-16">
      <div className="skeleton mb-10 h-10 w-72 max-w-full" aria-hidden="true" />
      <p className="appear-late mb-6 text-lg">
        The shop is waking up. The first visit after a quiet time can take up to a minute.
      </p>
      <ProductGridSkeleton count={8} />
    </div>
  );
}
