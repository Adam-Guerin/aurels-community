"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ClearableSearch, LoadingSurface } from "@/app/components/design-system/motion/controls";
import { WorkspaceFrame } from "@/app/components/design-system/workspace-frame";
import { DataTable, FilterBar, Pagination, type Column } from "@/app/components/design-system/data";
import { Button, DecisionStatus, Field, MetricCard, PageHeading, Panel, Select, SurfaceState } from "@/app/components/design-system/primitives";
import { apiKeyHeaders, SESSION_AUTH_VALUE } from "@/app/dashboard/api-key";
import { dashboardAuditDetailHref } from "@/lib/aurels/dashboard-overview";
import type { AuditEvent } from "@/lib/aurels/types";

type Decision = "ALLOW" | "BLOCK" | "REQUIRE_APPROVAL";
type DateRange = "all" | "24h" | "7d" | "30d";
interface AuditPage { events: AuditEvent[]; pagination: { limit: number; has_more: boolean; next_cursor: string | null } }

const PAGE_SIZE = 25;
function sinceFor(range: DateRange, anchor: number): string | null {
  const duration = range === "all" ? null : { "24h": 86_400_000, "7d": 604_800_000, "30d": 2_592_000_000 }[range];
  return duration ? new Date(anchor - duration).toISOString() : null;
}

export default function DecisionsPage() {
  const apiKey = SESSION_AUTH_VALUE;
  const agentId = useSearchParams().get("agent_id");
  const [page, setPage] = useState<AuditPage>({ events: [], pagination: { limit: PAGE_SIZE, has_more: false, next_cursor: null } });
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [decision, setDecision] = useState<Decision | "ALL">("ALL");
  const [dateRange, setDateRange] = useState<DateRange>("all");
  const [rangeAnchor, setRangeAnchor] = useState(() => Date.now());
  const [cursor, setCursor] = useState<string | null>(null);
  const [cursorHistory, setCursorHistory] = useState<Array<string | null>>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("decision");
    if (requested === "ALLOW" || requested === "BLOCK" || requested === "REQUIRE_APPROVAL") setDecision(requested);
  }, []);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), kind: "decision" });
      if (cursor) params.set("cursor", cursor);
      if (search) params.set("q", search);
      if (agentId) params.set("agent_id", agentId);
      if (decision !== "ALL") params.set("decision", decision);
      const since = sinceFor(dateRange, rangeAnchor);
      if (since) params.set("since", since);
      const response = await fetch(`/api/v1/audit?${params.toString()}`, { headers: apiKeyHeaders(apiKey), cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error?.message ?? `Unable to load decisions (HTTP ${response.status}).`);
      setPage({
        events: Array.isArray(data.events) ? data.events : [],
        pagination: data.pagination ?? { limit: PAGE_SIZE, has_more: false, next_cursor: null },
      });
      setError(null);
    } catch (cause) {
      setPage({ events: [], pagination: { limit: PAGE_SIZE, has_more: false, next_cursor: null } });
      setError(cause instanceof Error ? cause.message : "Unable to load decisions.");
    } finally { setLoading(false); }
  }, [apiKey, agentId, cursor, dateRange, decision, rangeAnchor, search]);
  useEffect(() => { void loadEvents(); }, [loadEvents, reload]);

  const filtered = page.events;
  const count = (value: Decision) => page.events.filter((event) => event.result.decision === value).length;
  const resetPaging = (range: DateRange) => { setDateRange(range); setRangeAnchor(Date.now()); setCursor(null); setCursorHistory([]); };
  const applySearch = (value: string) => { setSearch(value); setCursor(null); setCursorHistory([]); };
  const applyDecision = (value: Decision | "ALL") => { setDecision(value); setCursor(null); setCursorHistory([]); };
  const nextPage = () => {
    if (!page.pagination.has_more || !page.pagination.next_cursor) return;
    setCursorHistory((history) => [...history, cursor]);
    setCursor(page.pagination.next_cursor);
  };
  const previousPage = () => {
    if (!cursorHistory.length) return;
    setCursor(cursorHistory[cursorHistory.length - 1]);
    setCursorHistory((history) => history.slice(0, -1));
  };


  const columns: Column<AuditEvent>[] = [
    { id: "event", title: "Event", rowHeader: true, cell: event => <Link href={dashboardAuditDetailHref(event.id)} className="au-mono" aria-label={`View decision ${event.id}`}>#{event.sequence}</Link> },
    { id: "agent", title: "Agent", cell: event => event.request.agent.name || event.request.agent.id },
    { id: "action", title: "Action", cell: event => {
      const blockingRules = event.result.decision === "BLOCK" ? event.result.matched_policies.filter(policy => policy.decision === "BLOCK") : [];
      const policies = blockingRules.length ? blockingRules : event.result.matched_policies;
      return <>
        <span className="au-mono">{event.request.action.provider}.{event.request.action.operation}</span>
        <p className="au-muted">{event.request.action.category} · {new Date(event.created_at).toLocaleString()}</p>
        {policies.length > 0 && <p className="au-muted">{blockingRules.length ? "Blocking rules" : "Matched policies"}: {policies.map(policy => policy.name).join(", ")}</p>}
        {event.result.risk_factors.length > 0 && <p className="au-muted">Risk signals: {event.result.risk_factors.join(" · ")}</p>}
      </>;
    } },
    { id: "decision", title: "Decision", cell: event => <DecisionStatus decision={event.result.decision} /> },
    { id: "risk", title: "Risk", numeric: true, cell: event => event.result.risk_score },
  ];

  return <WorkspaceFrame page="Decisions">
    <PageHeading title="Decisions" description="Review authorization outcomes, matched policies and risk signals."
      actions={<Button onClick={() => setReload(value => value + 1)} disabled={loading}><RefreshCw size={16} aria-hidden="true" /> Refresh</Button>} />
    <div className="au-stack">
      {agentId && <div className="au-context-bar"><p>Agent <code className="au-mono">{agentId}</code></p>
        <Link href="/dashboard/decisions" className="au-link" onClick={() => { setCursor(null); setCursorHistory([]); }}>Clear agent filter</Link></div>}
      <div className="au-metrics au-metrics--three">
        <MetricCard label="Allowed" value={count("ALLOW")} detail="On this page" />
        <MetricCard label="Approval required" value={count("REQUIRE_APPROVAL")} detail="On this page" />
        <MetricCard label="Blocked" value={count("BLOCK")} detail="On this page" />
      </div>
      <FilterBar>
        <form className="au-search-form" onSubmit={event => { event.preventDefault(); applySearch(searchInput.trim()); }}>
          <Field id="decision-search" label="Search"><ClearableSearch id="decision-search" className="au-input" value={searchInput}
            onValue={setSearchInput} onClear={() => applySearch("")} placeholder="Agent, provider or operation" /></Field>
          <Button type="submit">Search</Button>
          {search && <Button variant="ghost" onClick={() => { setSearchInput(""); applySearch(""); }}>Clear</Button>}
        </form>
        <Field id="decision-filter" label="Decision"><Select id="decision-filter" value={decision} onChange={event => applyDecision(event.target.value as Decision | "ALL")}>
          <option value="ALL">All decisions</option><option value="ALLOW">Allowed</option>
          <option value="REQUIRE_APPROVAL">Approval required</option><option value="BLOCK">Blocked</option>
        </Select></Field>
        <Field id="decision-date" label="Period"><Select id="decision-date" value={dateRange} onChange={event => resetPaging(event.target.value as DateRange)}>
          <option value="all">Any time</option><option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
        </Select></Field>
      </FilterBar>
      {error && <SurfaceState kind="error" title="Decisions unavailable" detail={error} />}
      <Panel title="Decision history" className="au-table-panel">
        <LoadingSurface loading={loading} label="Loading decisions" columns={3} reserve="185px"><DataTable label="Decision history"
          columns={columns} rows={filtered} rowKey={event => event.id} empty={<SurfaceState kind="empty" title="No decisions in this period"
            action={<Link className="au-link" href={process.env.NEXT_PUBLIC_AURELS_COMMUNITY === "1" ? "/api/openapi" : "/api-reference"}>Open the API reference</Link>} />} /></LoadingSurface>
        <Pagination label={`Page ${cursorHistory.length + 1} · ${filtered.length} of up to ${page.pagination.limit} decisions`}
          onPrevious={cursorHistory.length ? previousPage : undefined}
          onNext={page.pagination.has_more ? nextPage : undefined} busy={loading} />
      </Panel>
    </div>
  </WorkspaceFrame>;
}
