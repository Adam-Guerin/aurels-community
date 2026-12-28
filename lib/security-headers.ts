const POLICY_DIRECTIVES = [
  "default-src 'self'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "form-action 'self'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "connect-src 'self' https://*.supabase.co https://api.anthropic.com https://*.sentry.io",
  "upgrade-insecure-requests",
];

export const CONTENT_SECURITY_POLICY = POLICY_DIRECTIVES.join("; ");

export const SECURITY_HEADERS = [
  { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
] as const;

export function browserSecurityHeaders(supabaseUrl?: string, allowLoopbackHttp = false) {
  if (!supabaseUrl) return [...SECURITY_HEADERS];
  try {
    const url = new URL(supabaseUrl);
    const loopback = allowLoopbackHttp && url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
    if (url.username || url.password || (url.protocol !== "https:" && !loopback)) return [...SECURITY_HEADERS];
    const directives = POLICY_DIRECTIVES
      .filter(directive => !(loopback && directive === "upgrade-insecure-requests"))
      .map(directive => directive.startsWith("connect-src ") ? `${directive} ${url.origin}` : directive);
    return SECURITY_HEADERS.map(header => header.key === "Content-Security-Policy"
      ? { ...header, value: directives.join("; ") }
      : header);
  } catch {
    return [...SECURITY_HEADERS];
  }
}

