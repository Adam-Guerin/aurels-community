import type {
  ButtonHTMLAttributes, ComponentPropsWithRef, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes,
} from "react";
import { AlertCircle, Clock3, Inbox, LockKeyhole, LoaderCircle } from "lucide-react";

import { NumberPop } from "./motion/controls";

export type Tone = "neutral" | "accent" | "positive" | "warning" | "critical";

export function Button({ variant = "secondary", className = "", type = "button", ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost" }) {
  return <button type={type} className={`au-button au-button--${variant} ${className}`} {...props} />;
}

export function Input({ className = "", ...props }: ComponentPropsWithRef<"input">) {
  return <input className={`au-input ${className}`} {...props} />;
}

export function Select({ className = "", ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`au-input au-select ${className}`} {...props} />;
}

export function TextArea({ className = "", ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`au-input au-textarea ${className}`} {...props} />;
}

export function Field({ id, label, hint, error, children }: {
  id: string; label: string; hint?: string; error?: string; children: ReactNode;
}) {
  return <div className="au-field">
    <label htmlFor={id}>{label}</label>
    {children}
    {error ? <p id={`${id}-message`} className="au-field-error" role="alert">{error}</p> : hint && <p id={`${id}-message`}>{hint}</p>}
  </div>;
}

export function Status({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`au-status au-tone--${tone}`}><i aria-hidden="true" />{children}</span>;
}

export function DecisionStatus({ decision }: { decision: string }) {
  if (decision === "ALLOW") return <Status tone="positive">Allowed</Status>;
  if (decision === "BLOCK") return <Status tone="critical">Blocked</Status>;
  if (decision === "REQUIRE_APPROVAL") return <Status tone="warning">Review</Status>;
  return <Status>{decision || "Unknown"}</Status>;
}

export function Panel({ title, description, action, children, className = "" }: {
  title?: string; description?: string; action?: ReactNode; children: ReactNode; className?: string;
}) {
  return <section className={`au-panel ${className}`}>
    {(title || description || action) && <header className="au-panel-head">
      <div>{title && <h2>{title}</h2>}{description && <p>{description}</p>}</div>
      {action}
    </header>}
    {children}
  </section>;
}

export function PageHeading({ title, description, actions }: {
  title: string; description?: string; actions?: ReactNode;
}) {
  return <header className="au-page-heading">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {actions && <div className="au-actions">{actions}</div>}
  </header>;
}

export function MetricCard({ label, value, detail }: { label: string; value: ReactNode; detail: string }) {
  return <article className="au-panel au-metric">
    <h3>{label}</h3><strong>{typeof value === "number" ? <NumberPop value={value} /> : value}</strong><p>{detail}</p>
  </article>;
}

const stateIcons = { loading: LoaderCircle, empty: Inbox, error: AlertCircle, denied: LockKeyhole, pending: Clock3 };

export function SurfaceState({ kind, title, detail, action }: {
  kind: keyof typeof stateIcons; title: string; detail?: string; action?: ReactNode;
}) {
  const Icon = stateIcons[kind];
  return <div className={`au-state au-state--${kind}`} role={kind === "error" ? "alert" : "status"} aria-busy={kind === "loading"}>
    <Icon size={21} aria-hidden="true" />
    <div><strong>{title}</strong>{detail && <p>{detail}</p>}</div>
    {action}
  </div>;
}
