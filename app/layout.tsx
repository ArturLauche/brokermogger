import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";

import { env } from "@/lib/config/env";
import {
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_SHORT_DESCRIPTION,
  SITE_TAGLINE,
} from "@/lib/config/site";

import "./globals.css";

const geistSans = localFont({
  src: "./fonts/Geist-Variable.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
  display: "swap",
});

const geistMono = localFont({
  src: "./fonts/GeistMono-Variable.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  display: "swap",
});

type ThemePreference = "light" | "dark" | "system";

function parseThemePreference(raw: string | undefined): ThemePreference {
  if (raw === "light" || raw === "dark" || raw === "system") return raw;
  return "system";
}

// Synchronises `.dark` and colorScheme with OS preference when `data-theme="system"`
// before first paint. Runs under the per-request CSP nonce.
const THEME_INIT_SCRIPT =
  `(function(){try{var d=document.documentElement,t=d.getAttribute("data-theme")||"system";` +
  `if(t==="system"){var m=window.matchMedia("(prefers-color-scheme: dark)").matches;` +
  `d.classList.toggle("dark",m);d.style.colorScheme=m?"dark":"light";}}catch(e){}})();`;

// Nonces and deployment metadata must be evaluated for each actual request,
// including the root 404. Build placeholders must never enter served HTML.
export const dynamic = "force-dynamic";

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export function generateMetadata(): Metadata {
  return {
    metadataBase: new URL(env.APP_BASE_URL),
    title: {
      default: SITE_NAME,
      template: `%s | ${SITE_NAME}`,
    },
    applicationName: SITE_NAME,
    description: SITE_DESCRIPTION,
    authors: [{ name: SITE_NAME }],
    creator: SITE_NAME,
    category: "privacy",
    robots: {
      index: false,
      follow: false,
    },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      title: SITE_TAGLINE,
      description: SITE_SHORT_DESCRIPTION,
      locale: "en",
    },
    twitter: {
      card: "summary_large_image",
      title: SITE_TAGLINE,
      description: SITE_SHORT_DESCRIPTION,
    },
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection();
  const [cookieStore, headerStore] = await Promise.all([cookies(), headers()]);
  const theme = parseThemePreference(cookieStore.get("bm_theme")?.value);
  const nonce = headerStore.get("x-nonce") ?? undefined;
  const htmlClass = [
    "h-full antialiased",
    geistSans.variable,
    geistMono.variable,
    theme === "dark" ? "dark" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <html lang="en" className={htmlClass} data-theme={theme} suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
