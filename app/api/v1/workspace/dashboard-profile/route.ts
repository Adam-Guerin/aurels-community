import type { NextRequest } from "next/server";
import { authenticateRequest } from "@/lib/auth";
import { resolvePlatformSettings } from "@/lib/admin/config";

export async function GET(req: NextRequest) {
  const auth = await authenticateRequest(req);
  if (auth instanceof Response) return auth;
  const { data, error } = await auth.db.from("workspaces").select("platform_settings").eq("id", auth.workspace_id).maybeSingle();
  if (error) return Response.json({ error: "Dashboard configuration unavailable" }, { status: 503 });
  if (!data) return Response.json({ error: "Workspace not found" }, { status: 404 });
  try {
    const settings = resolvePlatformSettings(data.platform_settings);
    return Response.json({ title: settings.dashboard_title ?? "Overview", period: settings.dashboard_period ?? "latest", show_recent_activity: settings.show_recent_activity !== false }, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return Response.json({ error: "Invalid dashboard configuration" }, { status: 503 }); }
}
