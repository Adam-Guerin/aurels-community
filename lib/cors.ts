import type { NextRequest } from "next/server";

export const CORS_ALLOWED_METHODS = "GET,POST,PATCH,DELETE,OPTIONS";
export const CORS_ALLOWED_HEADERS = "Content-Type, x-api-key, x-aurel-csrf, Authorization, Idempotency-Key, X-Request-ID";

export type CorsDecision =
  | { allowed: true; origin: string | null }
  | { allowed: false; origin: string; reason: string };

export function parseAllowedOrigins(value = process.env.ALLOWED_ORIGINS): string[] {
  return (value ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function evaluateCorsOrigin(origin: string | null, allowedOrigins = parseAllowedOrigins()): CorsDecision {
  if (!origin) return { allowed: true, origin: null };
  // Browser credentials must never be exposed to an arbitrary origin in production.
  // Server-to-server callers normally omit Origin and remain unaffected.
  if (allowedOrigins.length === 0) {
    if (process.env.NODE_ENV === "production") {
      return { allowed: false, origin, reason: "ALLOWED_ORIGINS is not configured" };
    }
    return { allowed: true, origin };
  }
  if (allowedOrigins.includes(origin)) return { allowed: true, origin };
  return { allowed: false, origin, reason: "Origin is not allowed" };
}

export function corsHeaders(origin: string | null): HeadersInit {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": CORS_ALLOWED_METHODS,
    "Access-Control-Allow-Headers": CORS_ALLOWED_HEADERS,
    "Access-Control-Max-Age": "600",
    "Access-Control-Expose-Headers": "X-Request-ID, X-Aurels-Version",
    Vary: "Origin",
  };

  if (origin) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Credentials"] = "true";
  }

  return headers;
}

export function corsDecisionForRequest(req: NextRequest): CorsDecision {
  const origin = req.headers.get("origin");
  const allowedOrigins = parseAllowedOrigins();

  // Local development can use the same loopback host and port even when this
  // checkout has a separate production client allowlist in .env.
  if (origin && process.env.NODE_ENV !== "production") {
    try {
      const browserUrl = new URL(origin);
      const requestUrl = new URL(req.url);
      const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
      const requestHost = req.headers.get("host") ?? requestUrl.host;
      if (loopback.has(browserUrl.hostname) && loopback.has(requestUrl.hostname)
        && browserUrl.origin === origin && browserUrl.host === requestHost
        && browserUrl.port === requestUrl.port && browserUrl.protocol === requestUrl.protocol) {
        return { allowed: true, origin };
      }
    } catch { /* Malformed origins continue through the normal deny path. */ }
  }

  // A browser calling this site itself is same-origin even when an external
  // client allowlist is configured. The allowlist still gates other origins.
  if (origin) {
    const requestOrigin = new URL(req.url).origin;
    if (origin === requestOrigin) {
      return { allowed: true, origin };
    }
  }

  return evaluateCorsOrigin(origin, allowedOrigins);
}
