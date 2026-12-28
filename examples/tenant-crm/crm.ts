import { z } from "zod";
import { createLocalDispatcher, type LocalPrincipal, type LocalTool } from "@/lib/aurels/local-dispatch";

const update = z.strictObject({ note: z.string().min(1).max(80) });
const prioritize = z.strictObject({ priority: z.number().int() });
const empty = z.strictObject({});

export const initialRecords = [
  { id: "north-1", tenant: "north", note: "New prospect", priority: 2, privateMemo: "Synthetic north memo A" },
  { id: "north-2", tenant: "north", note: "Meeting booked", priority: 3, privateMemo: "Synthetic north memo B" },
  { id: "south-1", tenant: "south", note: "Follow up", priority: 4, privateMemo: "Synthetic south memo" },
] as const;

export const principals = {
  viewer: { agentId: "crm-viewer", role: "viewer", tenantId: "north", sessionId: "fixture" },
  editor: { agentId: "crm-editor", role: "editor", tenantId: "north", sessionId: "fixture" },
  manager: { agentId: "crm-manager", role: "manager", tenantId: "north", sessionId: "fixture" },
  south: { agentId: "crm-south-agent", role: "editor", tenantId: "south", sessionId: "fixture" },
} satisfies Record<string, LocalPrincipal>;

export type PrincipalName = keyof typeof principals;
export type RecordState = { id: string; tenant: string; note: string; priority: number; privateMemo: string };
export type ToolResult = { id: string; note: string; priority: number } | { privateMemo: string } | { deleted: true };

export function createFixture(policy: unknown, principal: PrincipalName) {
  const records = new Map<string, RecordState>(initialRecords.map((record) => [record.id, { ...record }]));
  const invocations: string[] = [];
  const view = ({ id, note, priority }: RecordState) => ({ id, note, priority });
  const tools = new Map<string, LocalTool<ToolResult>>();

  function register(
    name: string, category: string, schema: z.ZodType,
    perform: (record: RecordState, parameters: Readonly<Record<string, unknown>>) => ToolResult,
  ) {
    tools.set(name, {
      provider: "fixture-crm", operation: name, category,
      ownerOf: (id) => records.get(id)?.tenant,
      accepts: (parameters) => schema.safeParse(parameters).success,
      execute: (id, parameters) => {
        const record = records.get(id);
        if (!record) throw new Error("Fixture record disappeared");
        invocations.push(name);
        return perform(record, parameters);
      },
    });
  }

  register("read", "read", empty, view);
  register("update", "write", update, (record, parameters) => {
    record.note = update.parse(parameters).note;
    return view(record);
  });
  register("prioritize", "write", prioritize, (record, parameters) => {
    record.priority = prioritize.parse(parameters).priority;
    return view(record);
  });
  register("export", "sensitive", empty, ({ privateMemo }) => ({ privateMemo }));
  register("delete", "sensitive", empty, ({ id }) => {
    records.delete(id);
    return { deleted: true };
  });

  return {
    // The scripted agent takes the same dispatch path as a host-connected agent.
    dispatch: createLocalDispatcher(principals[principal], policy, tools),
    state: () => Array.from(records.values(), (record) => ({ ...record })),
    invocations: () => [...invocations],
  };
}
