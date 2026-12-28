import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { canonicalizeAuditValue } from "@/lib/audit";
import { snapshotJson } from "@/packages/sdk/src/exact-json";
import type { AurelActionRequest } from "@/lib/actions/protocol";

const VERSION="action-provenance-v1-hmac-sha256" as const;
const id=z.string().min(1).max(256);
export const ActionProvenanceSchema=z.object({
  version:z.literal(VERSION),
  payload:z.object({workspace_id:id,api_key_id:id,approved_by:id,action_hash:z.string().regex(/^[a-f0-9]{64}$/),issued_at:z.number().int().nonnegative().safe(),expires_at:z.number().int().nonnegative().safe()}).strict(),
  signature:z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export type ActionProvenance=z.infer<typeof ActionProvenanceSchema>;
export interface ProvenanceScope { workspaceId?:string; apiKeyId?:string }

function fingerprint(action:AurelActionRequest):string {
  const copy=snapshotJson(action,true);
  if(copy.context){delete copy.context.provenance;if(!Object.keys(copy.context).length)delete copy.context;}
  return createHash("sha256").update(canonicalizeAuditValue(copy)).digest("hex");
}
function signature(payload:ActionProvenance["payload"],secret:string):string {
  return createHmac("sha256",secret).update(canonicalizeAuditValue({version:VERSION,payload})).digest("hex");
}
/** Server/issuer use only. This dedicated secret must never reach an agent. */
export function issueActionProvenance(action:AurelActionRequest,principal:{workspaceId:string;apiKeyId:string;humanId:string},now=Date.now()):ActionProvenance {
  const secret=process.env.AURELS_PROVENANCE_SIGNING_SECRET;
  if(!secret || secret.length<32)throw new Error("Dedicated provenance signing secret is unavailable");
  const payload={workspace_id:principal.workspaceId,api_key_id:principal.apiKeyId,approved_by:principal.humanId,action_hash:fingerprint(action),issued_at:now,expires_at:now+60_000};
  return ActionProvenanceSchema.parse({version:VERSION,payload,signature:signature(payload,secret)});
}
export function hasVerifiedActionProvenance(action:AurelActionRequest,scope:ProvenanceScope={},now=Date.now()):boolean {
  try {
    const secret=process.env.AURELS_PROVENANCE_SIGNING_SECRET;
    if(!secret || secret.length<32 || !scope.workspaceId || !scope.apiKeyId)return false;
    const parsed=ActionProvenanceSchema.safeParse(action.context?.provenance);
    if(!parsed.success)return false;
    const {payload,signature:provided}=parsed.data;
    if(payload.workspace_id!==scope.workspaceId || payload.api_key_id!==scope.apiKeyId || payload.issued_at>now || payload.expires_at<=now || payload.expires_at<=payload.issued_at || payload.expires_at-payload.issued_at>300_000 || payload.action_hash!==fingerprint(action))return false;
    return timingSafeEqual(Buffer.from(signature(payload,secret),"hex"),Buffer.from(provided,"hex"));
  }catch{return false;}
}
/** Unauthenticated labels cannot exempt any supplied context from inspection. */
export function actionForAnalysis(action:AurelActionRequest,scope:ProvenanceScope={}):AurelActionRequest {
  const copy=snapshotJson(action,true);
  if(!hasVerifiedActionProvenance(copy,scope) && copy.context?.executionEvents){
    copy.context.executionEvents=copy.context.executionEvents.map(event=>({...event,trust:"untrusted"}));
  }
  return copy;
}
