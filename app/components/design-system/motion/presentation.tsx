import type { CSSProperties, ReactNode } from "react";

export function TextReveal({ text, variant = "words" }: {
  text: string; variant?: "words" | "lines" | "fade";
}) {
  const pieces = variant === "words" ? text.split(/(\s+)/) : variant === "lines" ? text.split("\n") : [text];
  let order = 0;
  return <span className="am-reveal">
    <span className="am-sr">{text.replaceAll("\n", " ")}</span>
    <span aria-hidden="true">{pieces.map((piece, index) => variant === "words" && /^\s+$/.test(piece) ? piece :
      <span key={index} data-variant={variant} data-word={variant !== "lines" ? "" : undefined}
        data-line={variant === "lines" ? "" : undefined} data-mask={variant !== "fade" ? "" : undefined}
        style={{ "--am-index": Math.min(order++, 12) } as CSSProperties}>
        <span data-piece="">{piece}</span>
      </span>)}</span>
  </span>;
}

export function TextSwap<State extends string>({ state, labels }: { state: State; labels: Record<State, string> }) {
  return <span className="am-swap">
    <span className="am-sr">{labels[state]}</span>
    {Object.entries<string>(labels).map(([key, label]) =>
      <span key={key} aria-hidden="true" data-active={key === state}>{label}</span>)}
  </span>;
}

export function IconSwap({ active, idle, selected }: { active: boolean; idle: ReactNode; selected: ReactNode }) {
  return <span className="am-icon" aria-hidden="true">
    <span data-active={!active}>{idle}</span><span data-active={active}>{selected}</span>
  </span>;
}

export function SuccessCheck({ circle = false, size = 16, label }: { circle?: boolean; size?: number; label?: string }) {
  return <span className="am-check" data-circle={circle ? "" : undefined} role={label ? "img" : undefined}
    aria-label={label} aria-hidden={label ? undefined : true}>
    <svg viewBox="0 0 16 16" width={size} height={size} fill="none" aria-hidden="true">
      <path className="am-stroke" pathLength="1" d="m3 8 3.3 3.3L13 4.5" stroke="currentColor" strokeWidth="1.8"
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </span>;
}

export function ErrorFeedback({ message, attempt, className = "", id }: {
  message: string; attempt?: string | number; className?: string; id?: string;
}) {
  return <div id={id} role="alert" className={className}>
    <div className="am-error" key={attempt ?? message}>{message}</div>
  </div>;
}

export function CardStack({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`am-stack ${className}`}>{children}</div>;
}

export type Avatar = { id: string; label: string; initials: string };
export function AvatarGroup({ items, label, limit = 4 }: { items: readonly Avatar[]; label: string; limit?: number }) {
  const faces = items.slice(0, limit);
  if (items.length > limit) faces.push({ id: "more", label: `${items.length - limit} more`, initials: `+${items.length - limit}` });
  if (!faces.length) return null;
  return <ul className="am-avatar-group" aria-label={label} style={{ "--am-count": faces.length } as CSSProperties}>
    {faces.map((item, index) => <li key={item.id} style={{ "--am-index": index } as CSSProperties}>
      <span className="am-focus" tabIndex={0} role="img" title={item.label} aria-label={item.label}>{item.initials}</span>
    </li>)}
  </ul>;
}
