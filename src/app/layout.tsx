import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { NEUTRAL_NAME } from "@/lib/firm";
import "./globals.css";
import { view } from "./view";

// A signed-in page names the firm on its tab itself (src/app/firm.ts). The sign-in page is open to anyone and keeps
// the neutral name.
export const metadata: Metadata = { title: NEUTRAL_NAME, robots: { index: false, follow: false } };

// The type of look 1. The files are fetched when the app is built and served with it: a screen asks no other
// site for a font. Both carry Cyrillic, so a Russian line is set in the same type as an English one.
const geist = Geist({ subsets: ["latin", "cyrillic"], variable: "--font-geist" });
const geistMono = Geist_Mono({ subsets: ["latin", "cyrillic"], variable: "--font-geist-mono" });

// The page says which language its plain layer is in. A screen still in English says so on its own main part.
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { lang } = await view();
  return (
    <html lang={lang} className={`${geist.variable} ${geistMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
