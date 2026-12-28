import type { NextRequest } from "next/server";

/**
 * Return a client identity only when the deployment edge has authenticated the
 * forwarding metadata. In production, an arbitrary caller must never select
 * a fresh rate-limit bucket by sending a spoofed forwarded-for header.
 */
export function trustedClientIdentity(req: NextRequest): string | null {
  const vercelRequestId = req.headers.get("x-vercel-id")?.trim();
  const vercelForwarded = req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelRequestId && vercelForwarded) return vercelForwarded;
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (vercelRequestId && realIp) return realIp;
  // Local/test servers do not have the Vercel edge header. Keep the fallback
  // only outside production so deployed callers cannot spoof this value.
  if (process.env.NODE_ENV !== "production") {
    const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (forwarded) return forwarded;
    if (realIp) return realIp;
    return "local";
  }
  return null;
}

/** Scope a public-demo quota only to an edge-authenticated visitor identity. */
export function demoRateLimitIdentity(clientIdentity: string): string {
  return `demo-client:${clientIdentity}`;
}
