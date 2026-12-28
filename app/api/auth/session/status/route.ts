import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { DASHBOARD_SESSION_COOKIE, validateDashboardSessionToken } from "@/lib/dashboard-session";
import { createServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const token = (await cookies()).get(DASHBOARD_SESSION_COOKIE)?.value;
  let authenticated = false;
  if (token) {
    try {
      authenticated = (await validateDashboardSessionToken(token, createServerClient())).valid;
    } catch {
      authenticated = false;
    }
  }
  return NextResponse.json({ authenticated }, { headers: { "Cache-Control": "private, no-store" } });
}
