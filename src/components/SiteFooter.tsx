import Link from "next/link";
import Tibeb from "@/components/Tibeb";

const links = [
  { href: "/", label: "Shop" },
  { href: "/cart", label: "Cart" },
  { href: "/profile", label: "Your account" },
];

export default function SiteFooter() {
  return (
    <footer className="mt-20">
      <Tibeb />
      <div className="bg-[#0f4d3f] text-white">
        <div className="shell flex flex-wrap items-end justify-between gap-8 py-10">
          <div className="max-w-sm space-y-2">
            <p lang="am" className="font-ethiopic text-4xl font-black leading-none">
              አራዳ
            </p>
            <p className="text-balance">Named after the old market quarter on the hill in Addis Ababa.</p>
            <p className="text-balance">We deliver in Addis Ababa. Pay with Telebirr, CBE Birr or card.</p>
          </div>
          <nav aria-label="Footer">
            <ul className="flex flex-wrap gap-x-6">
              {links.map(({ href, label }) => (
                <li key={href}>
                  <Link href={href} className="inline-block rounded-sm py-3 font-semibold underline-offset-4 outline-offset-2 hover:underline focus-visible:outline-[#f5b800]">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </div>
    </footer>
  );
}
