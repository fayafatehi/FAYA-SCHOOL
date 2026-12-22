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
};

export default nextConfig;
