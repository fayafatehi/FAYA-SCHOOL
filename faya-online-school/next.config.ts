import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page in this app resolves the session/locale from cookies, so all
  // routes render dynamically. Static prerendering (cacheComponents) fights
  // the root layout's cookies() access and breaks the /_not-found build.
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // Self-contained server bundle (server.js + traced node_modules) used by
  // the deployment stage; plain `next start` still works locally.
  output: "standalone",
  // Phase 9 security remediation: baseline response headers on every route.
  // CSP keeps Next.js working (inline bootstrap scripts + injected styles)
  // while restricting sources; tighten with nonces when the app moves to prod.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
          },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
    ]
  },
};

export default nextConfig;
