"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { ArrowUpRight, Search, X } from "lucide-react";
import { Button } from "./primitives";
import { ClearableSearch } from "./motion/controls";

export function Dialog({ open, onClose, title, description, kind = "dialog", children }: {
  open: boolean; onClose: () => void; title: string; description?: string;
  kind?: "dialog" | "drawer"; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const detail = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("[data-au-initial-focus]")?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return <dialog ref={ref} className={`au-dialog au-dialog--${kind}`}
    aria-labelledby={heading} aria-describedby={description ? detail : undefined}
    onCancel={(event) => { event.preventDefault(); onClose(); }}>
    <header className="au-dialog-head">
      <div><h2 id={heading}>{title}</h2>{description && <p id={detail}>{description}</p>}</div>
      <Button variant="ghost" aria-label={kind === "drawer" ? "Close drawer" : "Close dialog"} onClick={onClose}>
        <X size={19} aria-hidden="true" />
      </Button>
    </header>
    <div className="au-dialog-body">{children}</div>
  </dialog>;
}

interface Command { id: string; label: string; detail?: string; run: () => void }

export function CommandMenu({ open, onClose, commands }: {
  open: boolean; onClose: () => void; commands: Command[];
}) {
  const [query, setQuery] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const matches = commands.filter(command => `${command.label} ${command.detail ?? ""}`.toLowerCase().includes(query.trim().toLowerCase()));

  function close() {
    setQuery("");
    onClose();
  }

  function run(command: Command) {
    close();
    command.run();
  }

  function move(event: KeyboardEvent) {
    const buttons = Array.from(list.current?.querySelectorAll("button") ?? []);
    const index = buttons.findIndex(button => button === document.activeElement);
    if (event.key === "Enter" && event.target === field.current && matches[0]) {
      event.preventDefault();
      run(matches[0]);
      return;
    }
    if (!["ArrowDown", "ArrowUp"].includes(event.key) || !buttons.length) return;
    event.preventDefault();
    if (event.key === "ArrowUp" && index === 0) return field.current?.focus();
    buttons[event.key === "ArrowDown" ? (index + 1) % buttons.length : index < 0 ? buttons.length - 1 : index - 1]?.focus();
  }

  return <Dialog open={open} onClose={close} title="Command menu" description="Search the available destinations.">
    <div onKeyDown={move}>
      <div className="au-command-search">
        <Search size={16} aria-hidden="true" />
        <ClearableSearch inputRef={field} className="au-input" data-au-initial-focus aria-label="Search commands" placeholder="Search commands" value={query} onValue={setQuery} />
      </div>
      <ul ref={list} className="au-command-list">
        {matches.map(command => <li key={command.id}><button type="button" onClick={() => run(command)}>
          <span><strong>{command.label}</strong>{command.detail && <small>{command.detail}</small>}</span><ArrowUpRight size={16} aria-hidden="true" />
        </button></li>)}
      </ul>
      {!matches.length && <p role="status" className="au-muted">No commands match your search.</p>}
    </div>
  </Dialog>;
}
