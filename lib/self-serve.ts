function provisioningEmails(): string[] {
  return (process.env.AURELS_WORKSPACE_PROVISIONING_EMAILS ?? "")
    .split(",")
    .map(email => email.trim().toLowerCase())
    .filter(email => /^[^\s@]+@[^\s@]+$/.test(email));
}

/** Deployment operators explicitly enroll verified addresses for workspace creation. */
export function isWorkspaceSelfServeEnabled(): boolean {
  return process.env.AURELS_SELF_SERVE_ENABLED === "true" && provisioningEmails().length > 0;
}

export function canProvisionWorkspace(email: string): boolean {
  return isWorkspaceSelfServeEnabled() && provisioningEmails().includes(email.trim().toLowerCase());
}
