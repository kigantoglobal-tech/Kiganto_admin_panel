"use client";

import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useId, useSyncExternalStore } from "react";
import { activeHref, isNavGroup, type NavEntry, type NavLink } from "@/lib/nav";
import { cn } from "@/lib/utils";
import { NAV_ICONS } from "./nav-icons";
import {
  isSidebarCollapsed,
  setSidebarCollapsed,
  subscribeToRoot,
} from "./theme";

const notCollapsedOnServer = () => false;

/**
 * The product mark: "K" and "Company OS" (prototype header). The link is
 * named by its own text, "Company OS home", so the name starts with what is
 * shown (WCAG 2.5.3); folded, the words stay for screen readers only.
 */
export function Brand({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      className={cn("flex min-w-0 items-center gap-2.5 rounded-md", className)}
    >
      <span
        aria-hidden="true"
        className="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold"
      >
        K
      </span>
      <span className="sidebar-collapsed:sr-only truncate text-sm font-semibold">
        Company OS <span className="sr-only">home</span>
      </span>
    </Link>
  );
}

// TODO(P1-T11): the Inbox unread dot (docs/09 §2 "Inbox •3"), owned by P1-T19 since P1-T11.
// This branch has no RPC or view for the person's unread notification count (P1-T11's
// NotificationsProvider and its person:<uuid> channel are not merged here), so the dot is left
// out rather than guessed. When P1-T11 lands, show its unread count on the "inbox" link here.
function SidebarLink({
  link,
  current,
  collapsed,
}: {
  link: NavLink;
  current: boolean;
  collapsed: boolean;
}) {
  const Icon = NAV_ICONS[link.icon];
  return (
    <Link
      href={link.href}
      aria-current={current ? "page" : undefined}
      title={collapsed ? link.label : undefined}
      className={cn(
        "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors",
        "sidebar-collapsed:justify-center sidebar-collapsed:px-0",
        current
          ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
          : "text-sidebar-foreground hover:bg-accent hover:text-accent-foreground",
      )}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      <span className="sidebar-collapsed:sr-only truncate">{link.label}</span>
    </Link>
  );
}

function SidebarGroup({
  entry,
  current,
  collapsed,
}: {
  entry: Extract<NavEntry, { items: NavLink[] }>;
  current: string | null;
  collapsed: boolean;
}) {
  const headingId = useId();
  return (
    <li className="mt-4 first:mt-0">
      <div
        id={headingId}
        className="text-tertiary sidebar-collapsed:sr-only px-2.5 pb-1 text-xs font-medium"
      >
        {entry.label}
      </div>
      <ul aria-labelledby={headingId} className="flex flex-col gap-0.5">
        {entry.items.map((link) => (
          <li key={link.id}>
            <SidebarLink
              link={link}
              current={link.href === current}
              collapsed={collapsed}
            />
          </li>
        ))}
      </ul>
    </li>
  );
}

/**
 * The sidebar (docs/09 §1 and §2): only the modules the person's role can
 * open (lib/nav.ts, from docs/04 §3). 240 px, folded to 56 px on request; the
 * choice is kept on this device. Hidden below the md breakpoint, where
 * MobileNav takes over. A convenience only: RLS decides what each page shows.
 */
export function Sidebar({ entries }: { entries: NavEntry[] }) {
  const pathname = usePathname();
  const current = activeHref(pathname, entries);
  const collapsed = useSyncExternalStore(
    subscribeToRoot,
    isSidebarCollapsed,
    notCollapsedOnServer,
  );

  return (
    <aside className="bg-sidebar sidebar-collapsed:w-14 sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r transition-[width] md:flex">
      <div className="sidebar-collapsed:justify-center sidebar-collapsed:px-0 flex h-14 shrink-0 items-center border-b px-3">
        <Brand />
      </div>
      <nav
        aria-label="Main"
        className="sidebar-collapsed:px-1.5 flex-1 overflow-y-auto px-2 py-3"
      >
        <ul className="flex flex-col gap-0.5">
          {entries.map((entry) =>
            isNavGroup(entry) ? (
              <SidebarGroup
                key={entry.id}
                entry={entry}
                current={current}
                collapsed={collapsed}
              />
            ) : (
              <li key={entry.id}>
                <SidebarLink
                  link={entry}
                  current={entry.href === current}
                  collapsed={collapsed}
                />
              </li>
            ),
          )}
        </ul>
      </nav>
      <div className="sidebar-collapsed:justify-center flex shrink-0 border-t p-2">
        <button
          type="button"
          onClick={() => setSidebarCollapsed(!collapsed)}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="text-muted-foreground hover:bg-accent hover:text-accent-foreground flex size-9 items-center justify-center rounded-md"
        >
          {collapsed ? (
            <PanelLeftOpen aria-hidden="true" className="size-4" />
          ) : (
            <PanelLeftClose aria-hidden="true" className="size-4" />
          )}
        </button>
      </div>
    </aside>
  );
}
