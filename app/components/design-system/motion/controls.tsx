"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ComponentPropsWithRef, CSSProperties, ReactNode, RefObject } from "react";
import { Star, X } from "lucide-react";
import { motionMilliseconds, timing, useMotion, useVisible } from "./runtime";

export function NumberPop({ value, locale = "en", format, from }: {
  value: number; locale?: string; format?: Intl.NumberFormatOptions; from?: number;
}) {
  const formatKey = format && JSON.stringify(Object.entries(format).sort(([left], [right]) => left.localeCompare(right)));
  const formatter = useMemo(() => new Intl.NumberFormat(locale,
    formatKey ? Object.fromEntries(JSON.parse(formatKey)) : undefined), [locale, formatKey]);
  const output = useRef<HTMLSpanElement>(null);
  const displayed = useRef(from ?? value);
  const { reduced, speed } = useMotion();
  const final = formatter.format(value);
  useLayoutEffect(() => {
    const node = output.current;
    if (!node) return;
    const start = displayed.current;
    const paint = (next: number) => {
      displayed.current = next;
      const text = formatter.format(next);
      if (node.textContent !== text) node.textContent = text;
    };
    const duration = reduced || start === value ? 0 : timing(node, "enter", speed).duration;
    if (!duration || !Number.isFinite(start) || !Number.isFinite(value)) {
      paint(value);
      return;
    }

    const started = performance.now();
    let frame: number;
    paint(start);
    function tick(now: number) {
      const progress = Math.min((now - started) / duration, 1);
      paint(progress === 1 ? value : start + (value - start) * (1 - (1 - progress) ** 3));
      if (progress < 1) frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, formatter, reduced, speed]);
  return <span className="am-number">
    <span className="am-sr">{final}</span>
    <span data-measure="" aria-hidden="true">{final}</span>
    <span data-display="" ref={output} aria-hidden="true">{final}</span>
  </span>;
}

export function ClearableSearch({ value, onValue, onClear, inputRef, clearLabel = "Clear search", ...props }:
  Omit<ComponentPropsWithRef<"input">, "type" | "value" | "onChange" | "ref"> & {
    value: string; onValue: (value: string) => void; onClear?: () => void;
    inputRef?: RefObject<HTMLInputElement | null>; clearLabel?: string;
  }) {
  const ownInput = useRef<HTMLInputElement>(null);
  const field = inputRef ?? ownInput;
  const ghost = useRef<HTMLSpanElement>(null);
  const animation = useRef<Animation>(null);
  const { reduced, speed } = useMotion();
  const stop = useCallback(() => {
    animation.current?.cancel();
    if (ghost.current) ghost.current.textContent = "";
  }, []);
  useEffect(() => stop, [stop, reduced, speed]);

  function clear() {
    const copy = ghost.current;
    const input = field.current;
    stop();
    if (!reduced && copy && input && value) {
      const style = getComputedStyle(input);
      const blur = style.getPropertyValue("--au-motion-blur").trim();
      copy.style.font = style.font;
      copy.style.color = style.color;
      copy.textContent = value;
      const fade = copy.animate([{ opacity: 1 }, { opacity: 0, filter: `blur(${blur})` }], timing(copy, "micro", speed));
      animation.current = fade;
      fade.onfinish = () => { copy.textContent = ""; };
    }
    onValue("");
    input?.focus();
    onClear?.();
  }

  return <span className="am-search">
    <input {...props} ref={field} type="search" value={value} onChange={event => {
      stop();
      onValue(event.target.value);
    }} />
    <span className="am-search-ghost" ref={ghost} aria-hidden="true" />
    <button type="button" className="am-focus" aria-label={clearLabel} disabled={props.disabled || !value}
      onMouseDown={event => event.preventDefault()} onClick={clear}><X size={15} aria-hidden="true" /></button>
  </span>;
}

export function Checkbox({ indeterminate = false, className = "", ref, ...props }:
  Omit<ComponentPropsWithRef<"input">, "type"> & { indeterminate?: boolean }) {
  const control = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (control.current) control.current.indeterminate = indeterminate;
  }, [indeterminate]);
  const setRef = useCallback((input: HTMLInputElement | null) => {
    control.current = input;
    if (typeof ref === "function") return ref(input);
    if (ref) ref.current = input;
  }, [ref]);

  return <span className={`am-checkbox ${className}`}>
    <input {...props} className="am-focus" ref={setRef} type="checkbox" />
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path data-check="" pathLength="1" d="m3.7 8.2 2.8 2.7 5.8-5.7" />
      <path data-mixed="" pathLength="1" d="M4 8h8" />
    </svg>
  </span>;
}

export function FavoriteToggle({ pressed, onPressedChange, label, disabled }: {
  pressed: boolean; onPressedChange: (pressed: boolean) => void; label: string; disabled?: boolean;
}) {
  return <button type="button" className="am-favorite am-focus" aria-pressed={pressed} aria-label={label}
    disabled={disabled} onClick={() => onPressedChange(!pressed)}><Star size={20} aria-hidden="true" /></button>;
}

function PendingSkeleton({ kind, rows, columns }: { kind: "cards" | "table" | "form"; rows: number; columns: number }) {
  const region = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const visible = useVisible(region, ready);
  useEffect(() => {
    const node = region.current;
    if (!node) return;
    // Keep the delay tied to the actual request time, including in the lab.
    const delay = motionMilliseconds(getComputedStyle(node), "delay");
    const timer = window.setTimeout(() => setReady(true), delay);
    return () => clearTimeout(timer);
  }, []);
  return <div ref={region} className="am-skeletons" aria-hidden="true" data-kind={kind} data-ready={ready ? "" : undefined}
    data-visible={visible ? "" : undefined} style={{ "--am-columns": columns } as CSSProperties}>
    {Array.from({ length: rows }, (_, row) => <div className="am-skeleton-row" key={row}>
      {Array.from({ length: columns }, (_, column) => <span className="am-skeleton" key={column} />)}
    </div>)}
  </div>;
}

export function LoadingSurface({ loading, label, kind = "table", rows = 4, columns = 4, reserve, children }: {
  loading: boolean; label: string; kind?: "cards" | "table" | "form"; rows?: number; columns?: number;
  reserve?: string; children: ReactNode;
}) {
  const region = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = region.current;
    if (!node || !content.current || loading) return;
    const observer = new ResizeObserver(([entry]) => {
      node.style.setProperty("--am-last-height", `${entry.contentRect.height}px`);
    });
    observer.observe(content.current);
    return () => observer.disconnect();
  }, [loading]);

  return <div ref={region} className="am-load" data-loading={loading} style={{ "--am-reserve": reserve } as CSSProperties}>
    <span className="am-sr" role="status">{loading ? label : ""}</span>
    <div aria-busy={loading}>{loading ? <PendingSkeleton kind={kind} rows={rows} columns={columns} /> :
      <div className="am-content" ref={content}>{children}</div>}</div>
  </div>;
}
