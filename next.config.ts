import type { NextConfig } from "next";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { browserSecurityHeaders } from "./lib/security-headers";

const projectRoot = dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  ...(process.env.AURELS_STANDALONE === "1" ? { output: "standalone" } : {}),
  poweredByHeader: false,
  env: { NEXT_PUBLIC_AURELS_COMMUNITY: "1" },
  // Prevent webpack from bundling Supabase — its browser/node export conditions
  // cause "__webpack_modules__[moduleId] is not a function" in the server bundle.
  // Let Node.js load these at runtime instead.
  serverExternalPackages: ["@supabase/supabase-js", "@supabase/ssr"],
  turbopack: {
    root: projectRoot,
  },
  // Keep static page generation deterministic on constrained Windows/OneDrive
  // workspaces; CI/Linux can still override this if parallelism is desired.
  experimental: {
    cpus: 1,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: browserSecurityHeaders(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.AURELS_LOOPBACK_BROWSER === "1"),
      },
    ];
  },
};

// withSentryConfig (source map upload) is intentionally omitted.
// Runtime error capture is still active via sentry.{client,server,edge}.config.ts.
// To re-enable source map upload, add SENTRY_AUTH_TOKEN, SENTRY_ORG, SENTRY_PROJECT
// to your environment and wrap nextConfig with withSentryConfig here.

export default nextConfig;
