import Image from "next/image";
import Link from "next/link";
import Tibeb from "@/components/Tibeb";
import { formatMoney } from "@/lib/money";
import type { Product } from "@/lib/types";

/** The home page opening: a painted sign, and the shop's windows below it. */
export default function Shopfront({ products }: { products: Product[] }) {
  return (
    <section aria-label="Welcome">
      <div className="overflow-hidden bg-sign text-sign-foreground">
        <div className="shell grid items-end gap-x-10 gap-y-3 pt-6 pb-7 md:grid-cols-[auto_1fr] md:pt-8 md:pb-9">
          <p lang="am" className="font-ethiopic -ml-[0.04em] text-[clamp(6.5rem,25vw,19rem)] font-black leading-[0.95]">
            አራዳ
          </p>
          <div className="max-w-md md:pb-6">
            <h1 className="display text-3xl md:text-4xl">Coffee, leather, cloth and clay</h1>
            <p className="mt-3 text-lg">Priced in birr. Pay with Telebirr, CBE Birr or card.</p>
          </div>
        </div>
      </div>
      <Tibeb className="weave-in" />
      <ul className="grid grid-cols-2 bg-border gap-px md:grid-cols-[2fr_1fr_1fr]">
        {products.map((product, index) => (
          <li key={product.id} className={index === 0 ? "max-md:col-span-2" : undefined}>
            <Link href={`/products/${product.slug}`} className="group relative block outline-offset-[-6px]">
              <div className={`relative ${index === 0 ? "aspect-[4/3] md:aspect-auto md:h-[34rem]" : "aspect-[3/4] md:aspect-auto md:h-[34rem]"}`}>
                <Image
                  src={product.imageUrl}
                  alt=""
                  fill
                  preload={index === 0}
                  sizes={index === 0 ? "(min-width: 768px) 50vw, 100vw" : "(min-width: 768px) 25vw, 50vw"}
                  className="object-cover"
                />
              </div>
              <span className="absolute bottom-0 left-0 max-w-[92%] bg-surface px-4 py-3 leading-snug">
                <span className="block font-semibold group-hover:underline underline-offset-4">{product.name}</span>
                <span className="tabular-nums">{formatMoney(product.priceMinor)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
