import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Anita's Aromatics ERP",
  description: "Inventory, procurement, and B2B CRM for Anita's Aromatics.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
