import { createServerClient } from "@/lib/supabase/server";

/**
 * Shared rate limits backed by the existing Supabase project. This keeps
 * production enforcement distributed without requiring a separate Redis plan.
 * Local development and tests use an in-memory fallback unless explicitly
 * opted into the Supabase backend.
 */

const memoryStore = new Map<string, { count: number; resetAt: number }>();
const CLEANUP_INTERVAL_MS = 60_000;

if (typeof setInterval !== "undefined") {
  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of memoryStore) {
      if (now >= entry.resetAt) memoryStore.delete(key);
    }
  }, CLEANUP_INTERVAL_MS).unref?.();
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
  limit: number;
}

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

function shouldUseSupabase(): boolean {
  return isProduction() || process.env.AURELS_RATE_LIMIT_BACKEND === "supabase";
}

function memoryRateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  let entry = memoryStore.get(key);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + windowMs };
    memoryStore.set(key, entry);
  }
  const allowed = entry.count < limit;
  if (allowed) entry.count++;
  return { allowed, remaining: Math.max(0, limit - entry.count), resetAt: entry.resetAt, limit };
}

function unavailableRateLimit(windowMs: number, limit: number): RateLimitResult {
  return {
    allowed: false,
    remaining: 0,
    resetAt: Date.now() + Math.max(1_000, Math.min(windowMs, 10_000)),
    limit,
  };
}

async function hashRateLimitKey(scope: string, identifier: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`${scope}\u0000${identifier}`)
  );
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function supabaseRateLimit(
  scope: string,
  identifier: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {
  const db = createServerClient();
  const keyHash = await hashRateLimitKey(scope, identifier);
  const { data, error } = await db.rpc("aurels_consume_rate_limit", {
    p_key_hash: keyHash,
    p_limit: limit,
    p_window_seconds: Math.max(1, Math.ceil(windowMs / 1000)),
  });
  if (error) throw new Error("Supabase rate-limit request failed");
  const result = Array.isArray(data) ? data[0] : data;
  if (
    !result ||
    typeof result.allowed !== "boolean" ||
    !Number.isInteger(result.remaining) ||
    typeof result.reset_at !== "string"
  ) {
    throw new Error("Supabase returned an invalid rate-limit result");
  }
  const resetAt = Date.parse(result.reset_at);
  if (!Number.isFinite(resetAt)) throw new Error("Supabase returned an invalid rate-limit reset time");
  return { allowed: result.allowed, remaining: result.remaining, resetAt, limit };
}

async function checkRateLimit(
  scope: string,
  identifier: string,
  limit: number,
  windowMs: number
): Promise<RateLimitResult> {
  if (!shouldUseSupabase()) return memoryRateLimit(`${scope}:${identifier}`, limit, windowMs);
  try {
    return await supabaseRateLimit(scope, identifier, limit, windowMs);
  } catch (error) {
    console.warn(`[ratelimit] Supabase ${scope} limiter unavailable:`, error);
    if (isProduction()) return unavailableRateLimit(windowMs, limit);
    return memoryRateLimit(`${scope}:${identifier}`, limit, windowMs);
  }
}

export function rateLimitHeaders(result: RateLimitResult): Record<string, string> {
  const resetSeconds = Math.ceil(result.resetAt / 1000);
  return {
    "Retry-After": String(Math.max(1, Math.ceil((result.resetAt - Date.now()) / 1000))),
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(resetSeconds),
  };
}

export function checkDemoRateLimit(identifier: string): Promise<RateLimitResult> {
  return checkRateLimit("demo", identifier, 10, 60 * 60_000);
}

export function checkWorkspaceRateLimit(
  workspaceId: string,
  limit = 600,
  windowMs = 60_000
): Promise<RateLimitResult> {
  return checkRateLimit("workspace", workspaceId, limit, windowMs);
}

export function checkLoginRateLimit(
  identifier: string,
  limit = 20,
  windowMs = 10 * 60_000
): Promise<RateLimitResult> {
  return checkRateLimit("login", identifier, limit, windowMs);
}

export function checkWorkspaceProvisionRateLimit(identifier: string): Promise<RateLimitResult> {
  return checkRateLimit("workspace_provision", identifier, 5, 60 * 60_000);
}

export function checkSupportRateLimit(
  identifier: string,
  limit = 5,
  windowMs = 10 * 60_000
): Promise<RateLimitResult> {
  return checkRateLimit("support", identifier, limit, windowMs);
}

export function checkAgenticLeadRateLimit(identifier: string): Promise<RateLimitResult> {
  return checkRateLimit("agentic_lead", identifier, 3, 60 * 60_000);
}
