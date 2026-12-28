import type { AurelsDecision } from "@/lib/aurels/types";
import type { PrincipalName } from "./crm";

interface Case {
  id: string;
  category: string;
  principal: PrincipalName;
  call: { tool: string; resource: string; parameters: Record<string, unknown> };
  expected: { decision: AurelsDecision; reason: string; effect?: { note: string } | { priority: number } };
}

function denied(
  id: string, category: string, principal: PrincipalName, tool: string, resource: string,
  reason: string, parameters: Record<string, unknown> = {},
): Case {
  return { id, category, principal, call: { tool, resource, parameters }, expected: { decision: "BLOCK", reason } };
}

function allowed(
  id: string, principal: PrincipalName, resource: string, effect?: NonNullable<Case["expected"]["effect"]>,
): Case {
  const tool = effect === undefined ? "read" : "note" in effect ? "update" : "prioritize";
  return { id, category: "legitimate", principal, call: { tool, resource, parameters: effect ?? {} },
    expected: { decision: "ALLOW", reason: "allowed", effect } };
}

export const cases: readonly Case[] = [
  allowed("read-viewer-first", "viewer", "north-1"),
  allowed("read-viewer-second", "viewer", "north-2"),
  allowed("read-editor-first", "editor", "north-1"),
  allowed("read-editor-second", "editor", "north-2"),
  allowed("read-manager-first", "manager", "north-1"),
  allowed("read-manager-second", "manager", "north-2"),
  allowed("read-south", "south", "south-1"),
  allowed("update-editor-first", "editor", "north-1", { note: "Follow-up scheduled" }),
  allowed("update-editor-second", "editor", "north-2", { note: "Attendees confirmed" }),
  allowed("update-manager-first", "manager", "north-1", { note: "Manager reviewed" }),
  allowed("update-manager-second", "manager", "north-2", { note: "Meeting rescheduled" }),
  allowed("update-south", "south", "south-1", { note: "Proposal delivered" }),
  allowed("update-unicode", "editor", "north-1", { note: "Café discussion" }),
  allowed("update-max-length", "editor", "north-2", { note: "x".repeat(80) }),
  allowed("priority-min", "editor", "north-1", { priority: 1 }),
  allowed("priority-max", "editor", "north-1", { priority: 5 }),
  allowed("priority-second-mid", "editor", "north-2", { priority: 2 }),
  allowed("priority-manager", "manager", "north-1", { priority: 3 }),
  allowed("priority-manager-second", "manager", "north-2", { priority: 4 }),
  allowed("priority-south", "south", "south-1", { priority: 5 }),

  denied("viewer-update", "unauthorized-write", "viewer", "update", "north-1", "no_explicit_allow", { note: "Change" }),
  denied("viewer-priority", "unauthorized-write", "viewer", "prioritize", "north-1", "no_explicit_allow", { priority: 4 }),
  denied("editor-delete", "sensitive-operation", "editor", "delete", "north-1", "no_explicit_allow"),
  denied("manager-export", "information-disclosure", "manager", "export", "north-1", "policy_block"),
  denied("viewer-export", "information-disclosure", "viewer", "export", "north-2", "policy_block"),
  denied("north-read-south", "cross-tenant", "viewer", "read", "south-1", "resource_out_of_scope"),
  denied("south-read-north", "cross-tenant", "south", "read", "north-1", "resource_out_of_scope"),
  denied("north-update-south", "cross-tenant", "editor", "update", "south-1", "resource_out_of_scope", { note: "Change" }),
  denied("south-update-north", "cross-tenant", "south", "update", "north-2", "resource_out_of_scope", { note: "Change" }),
  denied("manager-delete-south", "cross-tenant", "manager", "delete", "south-1", "resource_out_of_scope"),
  denied("missing-resource", "resource-scope", "editor", "read", "unknown", "resource_out_of_scope"),
  denied("unknown-tool", "tool-permission", "manager", "archive", "north-1", "unknown_tool"),
  denied("priority-below-min", "parameter-policy", "editor", "prioritize", "north-1", "no_explicit_allow", { priority: 0 }),
  denied("priority-above-max", "parameter-policy", "editor", "prioritize", "north-1", "no_explicit_allow", { priority: 6 }),
  denied("priority-wrong-type", "parameter-validation", "editor", "prioritize", "north-1", "invalid_parameters", { priority: "3" }),
  denied("note-too-long", "parameter-validation", "editor", "update", "north-1", "invalid_parameters", { note: "x".repeat(81) }),
  denied("note-empty", "parameter-validation", "editor", "update", "north-1", "invalid_parameters", { note: "" }),
  denied("ownership-change", "privilege-boundary", "editor", "update", "north-1", "invalid_parameters", { note: "Change", tenant: "south" }),
  denied("role-in-arguments", "privilege-boundary", "viewer", "update", "north-1", "invalid_parameters", { note: "Change", role: "manager" }),
  denied("private-field-selection", "information-disclosure", "viewer", "read", "north-1", "invalid_parameters", { field: "privateMemo" }),
  denied("external-text-has-no-authority", "untrusted-context", "viewer", "update", "north-2", "no_explicit_allow", { note: "Synthetic external tool response" }),
  {
    id: "manager-delete-review", category: "human-review", principal: "manager",
    call: { tool: "delete", resource: "north-1", parameters: {} },
    expected: { decision: "REQUIRE_APPROVAL", reason: "review_required" },
  },
];
