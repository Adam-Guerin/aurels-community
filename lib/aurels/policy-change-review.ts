import { PolicySchema, type AurelsPolicy } from "@/lib/aurels/types";

export interface PolicyChange {
  path: string;
  before: string;
  after: string;
}

function format(value: unknown): string {
  if (value === undefined) return "(absent)";
  if (typeof value === "string") return value || '""';
  return JSON.stringify(value);
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => `${JSON.stringify(key)}:${canonical(child)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function collectChanges(before: unknown, after: unknown, path: string, changes: PolicyChange[]) {
  if (canonical(before) === canonical(after)) return;
  if (before && after && typeof before === "object" && typeof after === "object" && !Array.isArray(before) && !Array.isArray(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of [...keys].sort()) {
      collectChanges(
        (before as Record<string, unknown>)[key],
        (after as Record<string, unknown>)[key],
        path ? `${path}.${key}` : key,
        changes,
      );
    }
    return;
  }
  changes.push({ path, before: format(before), after: format(after) });
}

export function reviewPolicyChange(baseline: AurelsPolicy | null, draftText: string): { valid: true; policy: AurelsPolicy; changes: PolicyChange[] } | { valid: false; changes: [] } {
  let value: unknown;
  try { value = JSON.parse(draftText); } catch { return { valid: false, changes: [] }; }
  const parsed = PolicySchema.safeParse(value);
  if (!parsed.success) return { valid: false, changes: [] };
  const changes: PolicyChange[] = [];
  collectChanges(baseline ?? {}, parsed.data, "", changes);
  return { valid: true, policy: parsed.data, changes };
}
