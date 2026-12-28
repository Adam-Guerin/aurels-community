"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AurelBrandMark } from "./AurelBrandMark";
import { useDashboardRole } from "@/app/dashboard/SessionBootstrap";
import type { ApiKeyRole } from "@/types";
import {
  Activity,
  LayoutDashboard,
  Settings,
  Key,
  Building2,
  ShieldCheck,
  ScrollText,
  GitPullRequestArrow,
  PlugZap,
  Download,
  BookOpen,
  CreditCard,
  MessageSquare,
  LogOut,
  Menu,
  X,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  ListChecks,
  Users,
  Network,
  FlaskConical,
} from "lucide-react";

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PRIMARY_WORKSPACE: NavItem[] = [
  { label: "Overview", href: "/dashboard", icon: LayoutDashboard },
  { label: "Agents", href: "/dashboard/agent-inventory", icon: Network },
  { label: "Decisions", href: "/dashboard/decisions", icon: ListChecks },
  { label: "Approvals", href: "/dashboard/approvals", icon: ShieldCheck },
  { label: "Activity", href: "/dashboard/activity", icon: Activity },
  { label: "Policies", href: "/dashboard/policies", icon: ScrollText },
];

const community = process.env.NEXT_PUBLIC_AURELS_COMMUNITY === "1";
const communityLinks = new Set([
  "/dashboard/account", "/dashboard/api-keys", "/dashboard/members", "/dashboard/workspaces",
  "/dashboard/settings", "/docs",
]);

const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  { label: "Additional controls", items: [
    { label: "Reviews", href: "/dashboard/reviews", icon: GitPullRequestArrow },
    { label: "Mandates", href: "/dashboard/mandates", icon: ScrollText },
    { label: "Payment audit", href: "/dashboard/audit", icon: ShieldCheck },
    { label: "Certification", href: "/dashboard/certification", icon: ShieldCheck },
    { label: "Payments", href: "/dashboard/payments", icon: CreditCard },
  ] },
  { label: "Workspace", items: [
    { label: "Integrations", href: "/dashboard/integrations", icon: PlugZap },
    { label: "API Keys", href: "/dashboard/api-keys", icon: Key },
    { label: "Members", href: "/dashboard/members", icon: Users },
    { label: "Workspaces", href: "/dashboard/workspaces", icon: Building2 },
    { label: "Settings", href: "/dashboard/settings", icon: Settings },
  ] },
  { label: "Account & help", items: [
    { label: "Account", href: "/dashboard/account", icon: Users },
    { label: "Usage", href: "/dashboard/usage", icon: Activity },
    { label: "Billing", href: "/dashboard/billing", icon: CreditCard },
    { label: "Invoices", href: "/dashboard/invoices", icon: ScrollText },
    { label: "Support", href: "/dashboard/support", icon: MessageSquare },
  ] },
  { label: "Resources", items: [
    { label: "Documentation", href: "/docs", icon: BookOpen },
    { label: "Plugins", href: "/plugins", icon: Download },
    { label: "Status", href: "/status", icon: Activity },
    ...(process.env.NEXT_PUBLIC_DEXPER_LOCAL_DEMO === "true" ? [{ label: "Dexper Demo", href: "/dashboard/dexper", icon: FlaskConical }] : []),
  ] },
];

const ADMIN_ONLY = new Set([
  "/dashboard/policies", "/dashboard/api-keys",
  "/dashboard/members", "/dashboard/settings", "/dashboard/billing", "/dashboard/invoices",
]);
const OPERATOR_ONLY = new Set([
  "/dashboard/reviews", "/dashboard/mandates", "/dashboard/audit",
  "/dashboard/certification", "/dashboard/payments", "/dashboard/integrations",
]);

export function Sidebar({ variant = "workspace", previewRole = "admin", appearance = "legacy" }: {
  variant?: "workspace" | "public" | "preview"; previewRole?: ApiKeyRole; appearance?: "legacy" | "system";
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [navReady, setNavReady] = useState(false);
  const mobileMenu = useRef<HTMLDetailsElement>(null);
  const pathname = usePathname();
  const isPublic = variant === "public";
  const isPreview = variant === "preview";
  const isGuest = isPublic || isPreview;
  const role = useDashboardRole();
  const navigationRole = isPreview ? previewRole : role;
  const [platformAdmin, setPlatformAdmin] = useState(false);
  useEffect(() => {
    try { setCollapsed(window.localStorage.getItem("aurels.sidebar.collapsed") === "true"); } catch { /* Storage is optional. */ }
    setNavReady(true);
  }, []);
  useEffect(() => {
    if (!navReady) return;
    document.documentElement.dataset.aurelSidebarCollapsed = String(collapsed);
    try { window.localStorage.setItem("aurels.sidebar.collapsed", String(collapsed)); } catch { /* Storage is optional. */ }
    return () => { delete document.documentElement.dataset.aurelSidebarCollapsed; };
  }, [collapsed, navReady]);
  useEffect(() => {
    if (isGuest || community) return;
    let active = true;
    fetch("/api/admin/access", { cache: "no-store" }).then((res) => res.json()).then((body) => {
      if (active) setPlatformAdmin(body.allowed === true);
    }).catch(() => { if (active) setPlatformAdmin(false); });
    return () => { active = false; };
  }, [isGuest]);
  const visibleItem = (item: NavItem) => !navigationRole || navigationRole === "admin"
    || (!ADMIN_ONLY.has(item.href) && (navigationRole === "operator" || !OPERATOR_ONLY.has(item.href)));
  const activeItem = ({ href }: NavItem) => pathname === href || (href !== "/dashboard" && pathname.startsWith(href + "/"))
    || (isPreview && pathname === "/dashboard-demo" && href === "/dashboard");
  const groups = isPublic
    ? [{ label: "Explore", items: [
      { label: "Dashboard demo", href: "/dashboard-demo", icon: LayoutDashboard },
      { label: "Capabilities", href: "/capabilities", icon: ShieldCheck },
      { label: "Use Cases", href: "/use-cases", icon: Activity },
      { label: "Plugins", href: "/plugins", icon: Download },
      { label: "Documentation", href: "/docs", icon: BookOpen },
      { label: "Pricing", href: "/pricing", icon: CreditCard },
      { label: "Status", href: "/status", icon: Activity },
      { label: "Support", href: "/support", icon: MessageSquare },
    ] }]
    : [...NAV_GROUPS, ...(platformAdmin ? [{ label: "Platform", items: [{ label: "Platform Admin", href: "/admin", icon: ShieldCheck }] }] : [])]
      .map((group) => ({ ...group, items: group.items.filter((item) => visibleItem(item) && (!community || communityLinks.has(item.href))) }))
      .filter((group) => group.items.length > 0);

  const renderLink = (item: NavItem, mobile: boolean) => {
    const isActive = activeItem(item);
    return <Link
      key={item.href}
      href={item.href}
      aria-current={isActive ? "page" : undefined}
      aria-label={!mobile && collapsed ? item.label : undefined}
      onClick={mobile ? () => { if (mobileMenu.current) mobileMenu.current.open = false; } : undefined}
      className={`flex min-h-11 items-center gap-3 border px-3 py-3 font-mono text-xs uppercase tracking-[0.08em] transition-colors ${
        isActive
          ? "border-stone-500 bg-stone-100 text-black"
          : "border-transparent text-stone-300 hover:border-stone-700 hover:bg-stone-950 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-300"
      }`}
    >
      <item.icon className="h-5 w-5 flex-shrink-0" aria-hidden="true" />
      {(!collapsed || mobile) && <span className="flex-1">{item.label}</span>}
    </Link>;
  };
  const secondaryActive = groups.some(group => group.items.some(activeItem));
  const renderItems = (mobile = false) => {
    const groupLinks = groups.map(group => <div key={group.label} className="pb-3">
      {(!collapsed || mobile) && <p className="px-3 pb-2 pt-4 font-mono text-[10px] uppercase tracking-[.16em] text-stone-600">{group.label}</p>}
      <div className="space-y-1">{group.items.map(item => renderLink(item, mobile))}</div>
    </div>);
    return <nav aria-label={isPublic ? "Site navigation" : isPreview ? "Workspace preview navigation" : "Workspace navigation"}
      className={appearance === "system" ? "au-side-links" : mobile ? "space-y-1 p-3" : "space-y-2 p-4"}>
      {isPublic ? groupLinks : <>
        <div className="space-y-1">{PRIMARY_WORKSPACE.filter(visibleItem).map(item => renderLink(item, mobile))}</div>
        <details className="au-side-more am-details group/more" open={secondaryActive || undefined}>
          <summary aria-label={!mobile && collapsed ? "Tools & settings" : undefined}
            className="flex min-h-11 list-none items-center gap-3 rounded-md px-3 text-sm focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
            <Ellipsis size={17} aria-hidden="true" />
            {(!collapsed || mobile) && <><span className="flex-1">Tools &amp; settings</span><ChevronRight size={15} className="am-chevron group-open/more:rotate-90" aria-hidden="true" /></>}
          </summary>
          {groupLinks}
        </details>
      </>}
    </nav>;
  };

  return (
    <>
    {appearance !== "system" && <a className="au-skip aurel-public-skip" href="#aurel-workspace-content">Skip to content</a>}
    <aside
      aria-label={isPublic ? "Site navigation" : isPreview ? "Workspace preview navigation" : "Workspace navigation"}
      className={`aurel-workspace-nav fixed left-0 top-0 z-50 hidden h-svh flex-col border-r border-stone-800 bg-black/90 am-sidebar-width lg:flex ${appearance === "system" ? "au-side" : ""} ${
        collapsed ? "w-16" : "w-64"
      }`}
    >
      {/* Logo */}
      <div className="h-16 flex items-center justify-between px-4 border-b border-stone-800">
        {!collapsed && (
          <Link href="/" className="flex items-center gap-2">
            <AurelBrandMark className="h-8 w-8 text-[#d9ff43]" />
            <span className="aurel-wordmark">AURELS<span>.</span></span>
          </Link>
        )}
        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
          aria-pressed={collapsed}
          className="flex h-11 w-11 items-center justify-center text-stone-400 transition-colors hover:bg-stone-900 hover:text-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-300"
        >
          {collapsed ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
        </button>
      </div>

      {/* Navigation */}
      <div className="min-h-0 flex-1 overflow-y-auto">{renderItems()}</div>

      {/* User section */}
      <div className="shrink-0 border-t border-stone-800 bg-black p-4">
        <Link
          href={isGuest ? "/auth/login" : "/auth/logout"}
          aria-label={collapsed ? isGuest ? "Sign in" : "Log out" : undefined}
          className={`flex items-center gap-3 border border-transparent px-3 py-2.5 font-mono text-xs uppercase tracking-[0.08em] text-stone-300 transition-colors hover:border-stone-700 hover:bg-stone-950 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-300 ${
            collapsed ? "justify-center" : ""
          }`}
        >
          {isGuest ? <Key className="h-5 w-5 flex-shrink-0" /> : <LogOut className="h-5 w-5 flex-shrink-0" />}
          {!collapsed && <span className="text-sm font-medium">{isGuest ? "Sign in" : "Logout"}</span>}
        </Link>
      </div>
    </aside>

    <header className={`aurel-workspace-mobile aurel-mobile-nav sticky top-0 z-50 flex h-16 items-center justify-between border-b border-stone-800 bg-black/95 px-4 lg:hidden ${appearance === "system" ? "au-side-mobile" : ""}`}>
      <Link href="/" className="flex items-center gap-2">
        <AurelBrandMark className="h-8 w-8 text-[#d9ff43]" />
        <span className="aurel-wordmark">AURELS<span>.</span></span>
      </Link>
      <details ref={mobileMenu} className="am-details group relative lg:hidden">
        <summary aria-label="Toggle navigation" className="flex h-11 w-11 list-none items-center justify-center border border-stone-700 text-stone-200 hover:bg-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-300 [&::-webkit-details-marker]:hidden">
          <Menu className="h-5 w-5 group-open:hidden" />
          <X className="hidden h-5 w-5 group-open:block" />
        </summary>
        <div className="fixed inset-x-0 top-16 z-40 max-h-[calc(100svh-4rem)] overflow-y-auto overscroll-contain border-b border-stone-800 bg-black shadow-2xl">
          {renderItems(true)}
          <Link href={isGuest ? "/auth/login" : "/auth/logout"} className="flex min-h-11 items-center gap-3 border-t border-stone-800 px-6 py-3 font-mono text-xs uppercase tracking-[0.08em] text-stone-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-300">
            {isGuest ? <Key className="h-5 w-5" /> : <LogOut className="h-5 w-5" />} {isGuest ? "Sign in" : "Logout"}
          </Link>
        </div>
      </details>
    </header>
    </>
  );
}
