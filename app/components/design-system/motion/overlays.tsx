"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, ReactNode } from "react";
import { AlertCircle, Info, Plus, TriangleAlert, X } from "lucide-react";
import { IconSwap, SuccessCheck } from "./presentation";
import { timing, useMotion } from "./runtime";

export type MenuAction = { id: string; label: string; icon?: ReactNode; run: () => void; disabled?: boolean };

export function ActionMenu({ label, actions, variant = "dropdown", iconOnly = false, className = "" }: {
  label: string; actions: readonly MenuAction[]; variant?: "dropdown" | "plus"; iconOnly?: boolean; className?: string;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const openingFocus = useRef<"first" | "last">("first");

  useEffect(() => {
    const panel = popover.current;
    const trigger = button.current;
    if (!panel || !trigger) return;

    function position() {
      if (!panel?.matches(":popover-open") || !trigger) return;
      const anchor = trigger.getBoundingClientRect();
      const { clientWidth: width, clientHeight: height } = document.documentElement;
      const edge = 8;
      const gap = 6;
      const roomBelow = height - anchor.bottom - gap - edge;
      const roomAbove = anchor.top - gap - edge;
      const panelHeight = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
      const panelWidth = panel.offsetWidth;
      const above = panelHeight > roomBelow && roomAbove > roomBelow;
      const maxHeight = Math.max(0, above ? roomAbove : roomBelow);
      const alignEnd = anchor.right >= panelWidth + edge;
      panel.style.maxHeight = `${maxHeight}px`;
      panel.style.top = `${above ? Math.max(edge, anchor.top - gap - Math.min(maxHeight, panelHeight)) : anchor.bottom + gap}px`;
      panel.style.left = `${Math.max(edge, Math.min(alignEnd ? anchor.right - panelWidth : anchor.left, width - panelWidth - edge))}px`;
      panel.style.setProperty("--am-origin", `${above ? "bottom" : "top"} ${alignEnd ? "right" : "left"}`);
      if (above) panel.style.setProperty("--am-origin-y", "var(--au-motion-small)");
      else panel.style.removeProperty("--am-origin-y");
    }

    function beforeToggle(event: Event) {
      // Place it at the trigger while the browser computes its open geometry.
      if ((event as ToggleEvent).newState !== "open" || !panel || !trigger) return;
      const anchor = trigger.getBoundingClientRect();
      panel.style.top = `${anchor.bottom + 6}px`;
      panel.style.left = `${anchor.left}px`;
    }

    function toggle(event: Event) {
      const next = (event as ToggleEvent).newState === "open";
      setOpen(next);
      if (next) {
        position();
        const items = panel?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
        if (items?.length) items[openingFocus.current === "last" ? items.length - 1 : 0].focus({ preventScroll: true });
        openingFocus.current = "first";
      }
    }
    panel.addEventListener("beforetoggle", beforeToggle);
    panel.addEventListener("toggle", toggle);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, { capture: true, passive: true });
    return () => {
      panel.removeEventListener("beforetoggle", beforeToggle);
      panel.removeEventListener("toggle", toggle);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, []);

  function move(event: KeyboardEvent) {
    if (event.key === "Tab") {
      // Keep the trigger focused before the native Tab default action runs.
      popover.current?.hidePopover();
      button.current?.focus();
      return;
    }
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    const items = Array.from(popover.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    if (!items.length) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 :
      (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
    items[next].focus();
  }

  return <>
    <button ref={button} type="button" className={`au-button am-focus ${variant === "plus" ? "am-goo-trigger" : ""} ${className}`}
      aria-label={iconOnly ? label : undefined} aria-controls={id} aria-haspopup="menu" aria-expanded={open} popoverTarget={id}
      onKeyDown={event => {
        if (!["ArrowDown", "ArrowUp"].includes(event.key) || open) return;
        event.preventDefault();
        openingFocus.current = event.key === "ArrowUp" ? "last" : "first";
        event.currentTarget.click();
      }}>
      {variant === "plus" && <IconSwap active={open} idle={<Plus size={16} />} selected={<X size={16} />} />}{!iconOnly && label}
    </button>
    <div ref={popover} id={id} popover="auto" role="menu" aria-label={label} className="am-popover am-morph"
      data-goo={variant === "plus" ? "" : undefined} onKeyDown={move}>
      {actions.map((action, index) => <button type="button" role="menuitem" className="am-focus" tabIndex={-1}
        key={action.id} disabled={action.disabled} style={{ "--am-index": index } as CSSProperties}
        onClick={() => { popover.current?.hidePopover(); button.current?.focus(); action.run(); }}>
        {action.icon}<span>{action.label}</span>
      </button>)}
    </div>
  </>;
}

type ToastTone = "success" | "warning" | "info" | "error";
type Toast = { id: number; tone: ToastTone; message: string };
const toastIcon = { warning: TriangleAlert, info: Info, error: AlertCircle };

export function useToasts() {
  const [items, setItems] = useState<Toast[]>([]);
  const sequence = useRef(0);
  function push(message: string, tone: ToastTone = "info") {
    const id = ++sequence.current;
    setItems(current => current.some(item => item.message === message && item.tone === tone) ? current : [...current, { id, message, tone }]);
  }
  function remove(id: number) {
    setItems(current => current.filter(item => item.id !== id));
  }
  return { items, push, remove };
}

export function ToastViewport({ items, remove }: Pick<ReturnType<typeof useToasts>, "items" | "remove">) {
  const viewport = useRef<HTMLUListElement>(null);
  const positions = useRef(new Map<number, number>());
  const origin = useRef<HTMLElement | null>(null);
  const exits = useRef(new Map<number, Animation>());
  const { reduced, speed } = useMotion();

  useLayoutEffect(() => {
    const children = Array.from(viewport.current?.querySelectorAll<HTMLLIElement>("li") ?? []);
    const changes = children.map(node => {
      const id = Number(node.dataset.toast);
      return { node, id, top: node.offsetTop + (viewport.current?.offsetTop ?? 0) };
    });
    const previous = positions.current;
    positions.current = new Map(changes.map(({ id, top }) => [id, top]));
    if (reduced || !viewport.current) return;
    const transition = timing(viewport.current, "standard", speed);
    for (const { node, top, id } of changes) {
      const old = previous.get(id);
      if (old !== undefined && old !== top && !exits.current.has(id)) {
        node.animate([{ translate: `0 ${old - top}px` }, { translate: "0 0" }], transition);
      }
    }
  }, [items, reduced, speed]);

  useEffect(() => {
    const activeExits = exits.current;
    return () => { activeExits.forEach(animation => animation.cancel()); activeExits.clear(); };
  }, []);

  useEffect(() => {
    if (reduced) exits.current.forEach(animation => animation.finish());
  }, [reduced]);

  function dismiss(id: number, node: HTMLLIElement | null) {
    if (exits.current.has(id)) return;
    const complete = () => {
      if (node?.contains(document.activeElement)) {
        const neighbor = node.nextElementSibling ?? node.previousElementSibling;
        const next = neighbor?.querySelector("button") ?? origin.current;
        next?.focus({ preventScroll: true });
      }
      exits.current.delete(id);
      remove(id);
    };
    if (reduced || !node) return complete();
    const exit = node.animate([
      { opacity: getComputedStyle(node).opacity },
      { opacity: 0, transform: "translateY(4px) scale(.98)" },
    ], { ...timing(node, "micro", speed), fill: "forwards" });
    exits.current.set(id, exit);
    exit.onfinish = complete;
  }

  return <>
    <div className="am-sr" role="status" aria-atomic="false" aria-relevant="additions">
      {items.filter(item => item.tone !== "error").map(item => <div key={item.id}>{item.message}</div>)}
    </div>
    <div className="am-sr" role="alert" aria-atomic="false" aria-relevant="additions">
      {items.filter(item => item.tone === "error").map(item => <div key={item.id}>{item.message}</div>)}
    </div>
    <ul className="am-toasts" ref={viewport} aria-label="Notifications" hidden={!items.length}
      onFocus={event => {
        if (event.relatedTarget instanceof HTMLElement && !event.currentTarget.contains(event.relatedTarget)) origin.current = event.relatedTarget;
      }}>
      {items.map(({ id, tone, message }) => {
        const Icon = tone === "success" ? SuccessCheck : toastIcon[tone];
        return <li key={id} className="am-toast" data-toast={id}>
          <span data-tone={tone} aria-hidden="true"><Icon size={17} /></span><span>{message}</span>
          <button type="button" className="am-focus" aria-label={`Dismiss: ${message}`}
            onClick={event => dismiss(id, event.currentTarget.closest("li"))}><X size={16} aria-hidden="true" /></button>
        </li>;
      })}
    </ul>
  </>;
}
