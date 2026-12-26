import type { Metadata } from "next";
import { Archivo, Noto_Sans_Ethiopic } from "next/font/google";
import SiteFooter from "@/components/SiteFooter";
import SiteHeader from "@/components/SiteHeader";
import { ThemeProvider } from "@/ThemeProvider";
import "./globals.css";

const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], axes: ["wdth"] });
const ethiopic = Noto_Sans_Ethiopic({ variable: "--font-noto-ethiopic", subsets: ["ethiopic"], weight: ["400", "900"] });

export const metadata: Metadata = {
  title: { default: "Arada Store", template: "%s | Arada Store" },
  description: "Coffee, leather, clothing and things for the home. Priced in birr.",
};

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
