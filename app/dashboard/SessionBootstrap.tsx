"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { storeSessionAuth } from "./api-key";
import type { ApiKeyRole } from "@/types";

const DashboardRoleContext = createContext<ApiKeyRole | null>(null);

export function useDashboardRole(): ApiKeyRole | null { return useContext(DashboardRoleContext); }

export function SessionBootstrap({ csrfToken, role, children }: { csrfToken: string; role: ApiKeyRole; children: ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    storeSessionAuth(csrfToken);
    setReady(true);
  }, [csrfToken]);

  return ready ? <DashboardRoleContext.Provider value={role}>{children}</DashboardRoleContext.Provider> : <div className="min-h-screen bg-black" role="status" aria-label="Opening workspace" />;
}
