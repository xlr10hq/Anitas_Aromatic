import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";

import "./globals.css";

/**
 * DESIGN.md §2 — Plus Jakarta Sans is the single app typeface. The loader
 * exposes it as `--font-plus-jakarta-sans`, which `globals.css` binds to
 * `--font-sans`.
 */
const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-plus-jakarta-sans",
});

export const metadata: Metadata = {
  title: "Anita's Aromatics ERP",
  description: "Inventory, procurement, and B2B CRM for Anita's Aromatics.",
};

/**
 * Applies the saved theme before first paint so the shell never flashes the
 * wrong surface. Defaults to the OS preference on a first visit.
 */
const THEME_BOOTSTRAP_SCRIPT = `(function(){try{var stored=localStorage.getItem("anita-theme");var dark=stored?stored==="dark":window.matchMedia("(prefers-color-scheme: dark)").matches;document.documentElement.classList.toggle("dark",dark);}catch(e){}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={jakarta.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
      </head>
      <body className="font-sans">{children}</body>
    </html>
  );
}
