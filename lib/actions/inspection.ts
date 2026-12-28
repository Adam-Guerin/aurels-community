import { snapshotJson } from "@/packages/sdk/src/exact-json";
import type { AurelActionRequest } from "./protocol";

/** Take one lossless argument snapshot before any risk or policy inspection. */
export function snapshotInspectedAction(input: AurelActionRequest): AurelActionRequest {
  // Optional envelope fields may be undefined in local callers. Snapshot the
  // envelope first to reject accessors without invoking them, then validate
  // arguments strictly so undefined properties cannot silently disappear.
  const action = snapshotJson(input, true);
  action.action.arguments = snapshotJson(input.action.arguments);
  if (new TextEncoder().encode(JSON.stringify(action)).byteLength > 64_000) {
    throw new Error("Action exceeds the complete inspection budget");
  }
  return action;
}
