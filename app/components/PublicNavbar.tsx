"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { AurelBrandMark } from "./AurelBrandMark";
import { IconSwap } from "@/app/components/design-system/motion/presentation";

const links = [
  { href: "/platform", label: "Platform" },
  { href: "/demo", label: "Demo" },
  { href: "/deployment", label: "Deployments" },
  { href: "/community", label: "Community" },
  { href: "/docs", label: "Docs" },
];
let cachedAuthentication: boolean | null = null;

export function PublicNavbar({ variant = "legacy" }: { variant?: "legacy" | "paper" } = {}) {
  const pathname = usePathname();
  const paper = variant === "paper";
  const [authenticated, setAuthenticated] = useState<boolean | null>(cachedAuthentication);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPath, setMenuPath] = useState(pathname);
  const toggle = useRef<HTMLButtonElement>(null);

  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMenuOpen(false);
  }

  useEffect(() => {
    if (paper) return;
    const controller = new AbortController();
    fetch("/api/auth/session/status", { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then((response) => response.ok ? response.json() : { authenticated: false })
      .then((data) => {
        cachedAuthentication = data.authenticated === true;
        setAuthenticated(cachedAuthentication);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [pathname, paper]);

  return (
    <header id="top" className={`public-navbar ${paper ? "public-navbar--paper" : ""}`} data-authenticated={authenticated === null ? "pending" : String(authenticated)}
      onKeyDown={event => { if (event.key === "Escape" && menuOpen) { setMenuOpen(false); toggle.current?.focus(); } }}>
      <div className="public-navbar-inner">
        <Link href="/" className="public-navbar-brand" aria-label="Aurels home">
          <AurelBrandMark className="public-navbar-mark" />
          <span>{paper ? "aurels" : "AURELS"}<span className="public-navbar-period">.</span></span>
        </Link>

        <nav className="public-navbar-links" aria-label="Main navigation">
          {links.map(({ href, label }) => (
            <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined}>{label}</Link>
          ))}
        </nav>

        <div className="public-navbar-actions">
          {paper ? <><Link href="/contact" className="public-navbar-login">Request a demo</Link><Link href="/docs#quickstart" className="public-navbar-cta">Quickstart <ArrowUpRight aria-hidden="true" /></Link></> : authenticated === null ? <span className="public-navbar-auth-pending" aria-hidden="true" /> : authenticated ? (
            <Link href="/dashboard" className="public-navbar-cta">Dashboard <ArrowUpRight aria-hidden="true" /></Link>
          ) : (
            <>
              <Link href="/auth/login" className="public-navbar-login">Log in</Link>
              <Link href="/contact" className="public-navbar-cta">Request a demo <ArrowUpRight aria-hidden="true" /></Link>
            </>
          )}
        </div>

        <button ref={toggle} className="public-navbar-toggle" type="button" aria-expanded={menuOpen} aria-controls="public-mobile-menu" aria-label={menuOpen ? "Close menu" : "Open menu"} onClick={() => setMenuOpen(!menuOpen)}>
          <IconSwap active={menuOpen} idle={<Menu />} selected={<X />} />
        </button>
      </div>

      <nav className="public-navbar-mobile am-morph" id="public-mobile-menu" aria-label="Mobile navigation" aria-hidden={!menuOpen} inert={!menuOpen} data-open={menuOpen}>
        {links.map(({ href, label }) => <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} onClick={() => setMenuOpen(false)}>{label}<ArrowUpRight aria-hidden="true" /></Link>)}
        <div className="public-navbar-mobile-actions">
          {paper ? <><Link href="/contact" onClick={() => setMenuOpen(false)}>Request a demo</Link><Link href="/docs#quickstart" onClick={() => setMenuOpen(false)}>Quickstart</Link></> : authenticated === null ? <span className="public-navbar-auth-pending" aria-hidden="true" /> : authenticated ? <Link href="/dashboard" onClick={() => setMenuOpen(false)}>Dashboard ↗</Link> : <><Link href="/auth/login" onClick={() => setMenuOpen(false)}>Log in</Link><Link href="/contact" onClick={() => setMenuOpen(false)}>Request a demo ↗</Link></>}
        </div>
      </nav>
    </header>
  );
}
