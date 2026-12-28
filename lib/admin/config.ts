import { z } from "zod";

// Server-owned catalog: administrators choose models, never outbound URLs or keys.
export const ANTHROPIC_MODELS = ["claude-sonnet-4-6", "claude-opus-4-6", "claude-haiku-4-5-20251001"] as const;
export const PlatformSettingsSchema = z.object({
  action_provider: z.enum(["anthropic", "laya"]).optional(),
  anthropic_model: z.enum(ANTHROPIC_MODELS).optional(),
  ollama_model: z.string().trim().min(1).max(100).regex(/^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/).optional(),
  dashboard_period: z.enum(["latest", "24h", "7d", "30d"]).optional(),
  dashboard_title: z.string().trim().min(1).max(80).optional(),
  show_recent_activity: z.boolean().optional(),
}).strict();
export type PlatformSettings = z.infer<typeof PlatformSettingsSchema>;

export const CompanyMutationSchema = z.object({
  name: z.string().trim().min(2).max(80),
  expected_version: z.number().int().min(0),
  status: z.enum(["active", "trialing", "past_due", "suspended"]),
  plan: z.enum(["pilot", "starter", "growth", "enterprise"]),
  monthly_limit: z.number().int().min(1).max(100_000_000).nullable(),
  settings: PlatformSettingsSchema,
}).strict();
export const CreateCompanySchema = z.object({ name: z.string().trim().min(2).max(80) }).strict();

export function resolvePlatformSettings(raw: unknown): PlatformSettings {
  const parsed = PlatformSettingsSchema.safeParse(raw ?? {});
  if (!parsed.success) throw new Error("Invalid platform model/dashboard configuration");
  return parsed.data;
}

export function isPlatformAdmin(userId?: string, env: Record<string, string | undefined> = process.env): boolean {
  if (!userId) return false;
  return (env.AURELS_PLATFORM_ADMIN_USER_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean).includes(userId);
}

export const SAFE_COMPANY_COLUMNS = "id,name,created_at,platform_settings,platform_version";
export const COMPANY_COLUMNS = `${SAFE_COMPANY_COLUMNS},policy`;

export interface AdminCompany {
  id: string;
  name: string;
  created_at: string;
  platform_version: number;
  platform_settings: PlatformSettings;
  status: string;
  plan: string;
  monthly_limit: number | null;
}

export function presentCompany(row: Record<string, unknown>): AdminCompany {
  const policy = row.policy && typeof row.policy === "object" ? row.policy as Record<string, unknown> : {};
  return {
    id: String(row.id), name: String(row.name), created_at: String(row.created_at),
    platform_version: Number(row.platform_version ?? 0),
    platform_settings: resolvePlatformSettings(row.platform_settings),
    status: typeof policy.workspace_status === "string" ? policy.workspace_status : "active",
    plan: typeof policy.billing_plan === "string" ? policy.billing_plan : "pilot",
    monthly_limit: typeof policy.monthly_verification_limit === "number" ? policy.monthly_verification_limit : null,
  };
}

export function modelAvailability(env: Record<string, string | undefined> = process.env) {
  return {
    anthropic: Boolean(env.ANTHROPIC_API_KEY?.trim()),
    laya: Boolean(env.AURELS_LAYA_BASE_URL?.trim()),
    ollama: Boolean(env.OLLAMA_BASE_URL?.trim()),
  };
}
