import { createHash } from "node:crypto";
import { canonicalize } from "./audit";
import type { AuthorizationRequest } from "./types";

/** Bind every caller-supplied policy input, including explicit timestamps.
 * Generated timestamps are excluded from an otherwise identical retry. */
export function authorizationFingerprint(input: AuthorizationRequest): string {
  return createHash("sha256").update(canonicalize(JSON.parse(JSON.stringify(input)))).digest("hex");
}

export class AuthorizationConflict extends Error {
  constructor() { super("Authorization request ID conflicts with a different security request"); this.name = "AuthorizationConflict"; }
}
