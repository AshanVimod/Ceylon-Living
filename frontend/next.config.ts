import fs from "node:fs";
import type { NextConfig } from "next";

// One settings file for the whole project, next to .env.example.
if (fs.existsSync("../.env")) process.loadEnvFile("../.env");

const isDev = process.env.NODE_ENV === "development";

// Cloudflare's "are you a person" check on the sign-in forms.
const personCheck = "https://challenges.cloudflare.com";

// Everything is locked to this site, the photo CDN and that check. Scripts allow 'unsafe-inline' because Next.js's own start-up
// scripts need it on prerendered pages.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${personCheck}${isDev ? " 'unsafe-eval'" : ""}`,
  `frame-src ${personCheck}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://images.unsplash.com",
  "font-src 'self'",
  `connect-src 'self'${isDev ? " ws: wss:" : ""}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  // Browsers then refuse to open the site without https.
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  transpilePackages: ["@ceyliving/backend"],
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  images: {
    // The photo CDN resizes on request, so Next's own image optimiser isn't used.
    loader: "custom",
    loaderFile: "./src/lib/image-loader.ts",
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
