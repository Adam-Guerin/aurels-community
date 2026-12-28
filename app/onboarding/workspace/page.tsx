import { AurelPublicMain } from "@/app/components/AurelPublicShell";
import { WorkspaceProvisioning } from "@/app/onboarding/workspace/WorkspaceProvisioning";
import { isWorkspaceSelfServeEnabled } from "@/lib/self-serve";

export const dynamic = "force-dynamic";

export default function WorkspaceProvisioningPage() {
  const enabled = isWorkspaceSelfServeEnabled();
  return <AurelPublicMain>
    <div className="mx-auto w-full max-w-xl px-4 py-14 sm:px-6">
      <WorkspaceProvisioning enabled={enabled} />
    </div>
  </AurelPublicMain>;
}
