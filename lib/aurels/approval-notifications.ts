export interface ApprovalNotificationSettings {
  enabled: boolean;
  escalationMinutes: number;
}

export function approvalNotificationSettings(policy: Record<string, unknown> | null | undefined): ApprovalNotificationSettings {
  const raw = policy?.approval_escalation_minutes;
  return {
    enabled: policy?.approval_notifications_enabled === true,
    escalationMinutes: typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 10_080 ? raw : 30,
  };
}

export function approvalNotificationConfigError(enabled: boolean, webhookUrl: string | null | undefined, webhookSecret: string | null | undefined): string | null {
  if (!enabled) return null;
  if (!webhookUrl?.trim()) return "Configure a webhook URL before enabling approval notifications";
  if (!webhookSecret?.trim()) return "Configure a webhook secret to sign approval notifications";
  return null;
}
