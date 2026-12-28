import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button, Status, type Tone } from "./primitives";

export interface Column<Row> {
  id: string;
  title: string;
  cell: (row: Row) => ReactNode;
  numeric?: boolean;
  rowHeader?: boolean;
}

export function DataTable<Row>({ label, columns, rows, rowKey, empty }: {
  label: string; columns: Column<Row>[]; rows: Row[]; rowKey: (row: Row) => string; empty?: ReactNode;
}) {
  return <div className="au-table-region" tabIndex={0} role="region" aria-label={label}>
    <table className="au-table">
      <caption className="sr-only">{label}</caption>
      <thead><tr>{columns.map(column => <th scope="col" key={column.id} data-numeric={column.numeric || undefined}>{column.title}</th>)}</tr></thead>
      <tbody>
        {rows.map(row => <tr key={rowKey(row)}>{columns.map(column => {
          const Cell = column.rowHeader ? "th" : "td";
          return <Cell key={column.id} scope={column.rowHeader ? "row" : undefined} data-numeric={column.numeric || undefined}>{column.cell(row)}</Cell>;
        })}</tr>)}
        {!rows.length && <tr><td colSpan={columns.length}>{empty ?? "No records"}</td></tr>}
      </tbody>
    </table>
  </div>;
}

export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="au-filter-bar">{children}</div>;
}

export function Pagination({ label, onPrevious, onNext, busy = false }: {
  label: ReactNode; onPrevious?: () => void; onNext?: () => void; busy?: boolean;
}) {
  return <nav className="au-pagination" aria-label="Pagination">
    <span aria-live="polite">{label}</span>
    <div className="au-actions">
      <Button disabled={!onPrevious || busy} onClick={onPrevious}><ChevronLeft size={15} aria-hidden="true" /> Previous</Button>
      <Button disabled={!onNext || busy} onClick={onNext}>Next <ChevronRight size={15} aria-hidden="true" /></Button>
    </div>
  </nav>;
}

export function BarChart({ label, points }: {
  label: string; points: { label: string; value: number; detail?: string; showAxisLabel?: boolean }[];
}) {
  const max = Math.max(1, ...points.map(point => point.value));
  return <figure className="au-chart">
    <figcaption className="sr-only">{label}</figcaption>
    <div className="au-chart-bars" aria-hidden="true">
      {points.map((point, index) => <div key={`${point.label}-${index}`} className="au-chart-column" title={`${point.label}: ${point.detail ?? point.value}`}>
        <div className="au-chart-track"><span style={{ height: `${Math.max(0, point.value) / max * 100}%` }} /></div>
        <small>{point.showAxisLabel !== false && point.label}</small>
      </div>)}
    </div>
    <details className="au-chart-values">
      <summary>Chart data</summary>
      <dl>{points.map((point, index) => <div key={`${point.label}-${index}`}><dt>{point.label}</dt><dd>{point.detail ?? point.value}</dd></div>)}</dl>
    </details>
  </figure>;
}

export function Timeline({ items }: {
  items: { id: string; title: string; detail?: ReactNode; time?: string; tone?: Tone }[];
}) {
  return <ol className="au-timeline">
    {items.map(item => <li key={item.id}>
      <span className={`au-timeline-marker au-tone--${item.tone ?? "accent"}`} aria-hidden="true" />
      <div><strong>{item.title}</strong>{item.detail && <div className="au-muted">{item.detail}</div>}</div>
      {item.time && <span className="au-timeline-time">{item.time}</span>}
    </li>)}
  </ol>;
}

export interface TopologyBranch {
  id: string; label: string; detail: string; resource: string; tone: Tone; status: string;
}

export function Topology({ root, branches, selected, onSelect }: {
  root: { label: string; detail: string }; branches: TopologyBranch[];
  selected?: string; onSelect?: (id: string) => void;
}) {
  return <div className="au-topology" aria-label="Agent topology" role="group">
    <div className="au-topology-root"><strong>{root.label}</strong><small>{root.detail}</small></div>
    <ul style={{ gridTemplateColumns: `repeat(${Math.max(1, branches.length)}, minmax(124px, 1fr))` }}>
      {branches.map(branch => <li key={branch.id}>
        {onSelect ? <button type="button" aria-pressed={selected === branch.id} onClick={() => onSelect(branch.id)}><strong>{branch.label}</strong><small>{branch.detail}</small></button>
          : <div className="au-topology-static"><strong>{branch.label}</strong><small>{branch.detail}</small></div>}
        <div className={`au-topology-line au-tone--${branch.tone}`} aria-hidden="true" />
        <div className="au-topology-resource"><strong>{branch.resource}</strong><Status tone={branch.tone}>{branch.status}</Status></div>
      </li>)}
    </ul>
  </div>;
}
