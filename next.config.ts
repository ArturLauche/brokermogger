import type { NextConfig } from "next";

/**
 * Baseline security headers. The Content-Security-Policy is set per request in
 * `proxy.ts` because it carries a per response nonce.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-DNS-Prefetch-Control", value: "off" },
  {
    key: "Permissions-Policy",
    value:
      "accelerometer=(), autoplay=(), camera=(), display-capture=(), encrypted-media=(), fullscreen=(self), geolocation=(), gyroscope=(), microphone=(), midi=(), payment=(), usb=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  reactStrictMode: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  serverExternalPackages: ["@prisma/client", "pdfkit", "fontkit", "pino"],
  outputFileTracingIncludes: {
    "/api/requests/*/download": [
      "./app/fonts/Geist-Print.ttf",
      "./app/fonts/LICENSE.txt",
    ],
    "/requests/*/submit": ["./app/fonts/Geist-Print.ttf", "./app/fonts/LICENSE.txt"],
  },
  experimental: {
    // Server Actions are only accepted from the configured origins.
    serverActions: {
      bodySizeLimit: "9mb",
    },
  },
  async headers() {
    const crawlerResource = [
      { key: "Cross-Origin-Resource-Policy", value: "cross-origin" },
    ];
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      // CORP overrides must follow the catch-all. Next keeps the last matching
      // value for a given header, so crawlers would otherwise still see same-origin.
      {
        source: "/:file(opengraph-image|twitter-image|icon|apple-icon)",
        headers: crawlerResource,
      },
      {
        source: "/:file(opengraph-image|twitter-image|icon|apple-icon)/:path*",
        headers: crawlerResource,
      },
      {
        source: "/favicon.ico",
        headers: crawlerResource,
      },
    ];
  },
};

export default nextConfig;
