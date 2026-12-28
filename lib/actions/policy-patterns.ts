const PATTERN_FIELDS = ["allowed_tools", "blocked_tools", "approval_required_tools", "blocked_paths", "approval_paths", "blocked_argument_patterns", "approval_argument_patterns"] as const;
const MAX_PATTERN_LENGTH = 512;
const MAX_POLICY_PATTERNS = 128;

/** Validate the entire policy before matching: no ignored rules or flag rewrites. */
export function assertActionPolicyPatterns(policy: unknown): void {
  if (policy === undefined || policy === null) return;
  if (typeof policy !== "object" || Array.isArray(policy)) throw new Error("Action policy must be an object");
  const record = policy as Record<string, unknown>;
  if (record.default_decision !== undefined && !["allow", "require_approval", "block"].includes(record.default_decision as string)) {
    throw new Error("Invalid action policy default_decision");
  }
  for (const field of PATTERN_FIELDS) {
    const patterns = record[field];
    if (patterns === undefined) continue;
    if (!Array.isArray(patterns) || patterns.length > MAX_POLICY_PATTERNS) throw new Error(`Action policy ${field} must contain at most ${MAX_POLICY_PATTERNS} patterns`);
    for (const pattern of patterns) {
      if (typeof pattern !== "string" || !pattern.trim() || pattern.length > MAX_PATTERN_LENGTH) throw new Error(`Invalid action policy pattern in ${field}`);
      patternRegex(pattern);
    }
  }
}

export function matchesActionPattern(value: string, pattern: string): boolean {
  const expression = patternRegex(pattern);
  return expression ? expression.test(value) : value.toLowerCase().includes(pattern.toLowerCase());
}

function patternRegex(pattern: string): RegExp | undefined {
  if (!pattern.startsWith("/") || pattern.lastIndexOf("/") <= 0) return;
  const lastSlash = pattern.lastIndexOf("/");
  const source = pattern.slice(1, lastSlash);
  const flags = pattern.slice(lastSlash + 1);
  return compilePolicyRegex(source, flags);
}

export function compilePolicyRegex(source: unknown, flags = "i"): RegExp {
  if (typeof source !== "string" || source.length > MAX_PATTERN_LENGTH
    || /[^imsu]/.test(flags) || isUnsafeRegexSource(source)) {
    throw new Error("Unsupported action policy regular expression");
  }
  try { return new RegExp(source, flags); }
  catch { throw new Error("Invalid action policy regular expression"); }
}

function isUnsafeRegexSource(source: string): boolean {
  return /\\[1-9]/.test(source) || /\(\?<[!=]/.test(source)
    || /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)(?:[+*?]|\{\d+,?\d*\})/.test(source)
    || /(?:\.\*|\.\+).*(?:\.\*|\.\+)/.test(source);
}
