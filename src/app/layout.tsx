import type { Metadata } from "next";
import localFont from "next/font/local";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { ThemeProvider } from "@/ThemeProvider";
import "./globals.css";

// Fonts come from files, so a build never depends on Google's servers.
const archivo = localFont({
  src: "../../node_modules/@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2",
  variable: "--font-archivo",
  weight: "100 900",
  declarations: [{ prop: "font-stretch", value: "62% 125%" }],
});
const ethiopic = localFont({ src: "../fonts/arada-wordmark.woff2", variable: "--font-noto-ethiopic", weight: "900" });

export const metadata: Metadata = {
  title: { default: "Arada Store", template: "%s | Arada Store" },
  description: "Coffee, leather, clothing and things for the home. Priced in birr.",
};

// Seconds a page may take. The API can need a minute to wake, see src/lib/api.ts.
export const maxDuration = 90;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // next-themes sets the class before React starts, so this one mismatch is expected.
    <html lang="en" suppressHydrationWarning className={`${archivo.variable} ${ethiopic.variable} antialiased`}>
      <body className="flex min-h-dvh flex-col">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <SiteHeader />
          <main id="main" tabIndex={-1} className="flex-1 outline-none">
            {children}
          </main>
          <SiteFooter />
        </ThemeProvider>
      </body>
    </html>
  );
}
