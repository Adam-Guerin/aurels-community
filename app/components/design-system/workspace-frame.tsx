import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Sidebar } from "@/app/components/Sidebar";
import type { ApiKeyRole } from "@/types";

export function WorkspaceFrame({ page, navigation = "workspace", previewRole, children }: {
  page: string; navigation?: "workspace" | "public" | "preview"; previewRole?: ApiKeyRole; children: ReactNode;
}) {
  const context = navigation === "workspace" ? "Workspace" : "Dashboard preview";
  return <div className="au-system au-workspace">
    <a className="au-skip" href="#au-workspace-main">Skip to content</a>
    <Sidebar variant={navigation} previewRole={previewRole} appearance="system" />
    <main id="au-workspace-main" className="au-workspace-main lg:ml-64" tabIndex={-1}>
      <nav className="au-breadcrumb" aria-label="Breadcrumb">
        <Link href={navigation === "workspace" ? "/dashboard" : "/dashboard-demo"}>{context}</Link>
        <ChevronRight size={14} aria-hidden="true" />
        <span aria-current="page">{page}</span>
      </nav>
      <div className="au-workspace-body">{children}</div>
    </main>
  </div>;
}
