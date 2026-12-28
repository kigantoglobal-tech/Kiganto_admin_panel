"use client";

import { ChevronDown, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import Link from "next/link";
import { useId, useState, useSyncExternalStore } from "react";
import { useUnreadCount } from "@/components/notifications";
import {
  activeHref,
  isNavGroup,
  type NavEntry,
  type NavGroup,
  type NavLink,
} from "@/lib/nav";
import type { Branch } from "@/lib/units";
import { cn } from "@/lib/utils";
import { usePlacePath } from "./branch-page";
import { BranchMark } from "./BranchMark";
import { sumOf } from "./menu-counts";
import {
  useMenuCounts,
  WaitingCount,
  waitingText,
  WaitingWords,
} from "./MenuCounts";
import { NAV_ICONS } from "./nav-icons";
import {
  isSidebarCollapsed,
  setSidebarCollapsed,
  subscribeToRoot,
} from "./theme";

const notCollapsedOnServer = () => false;

/**
 * The product mark: "K" and "Kiganto OS". The link is named by its own text,
 * "K, Kiganto OS home", the one name of the home link (P2-T01), also on the
 * top bar's link on a phone. It starts with what is shown: "K Kiganto OS",
 * or only "K" when folded (WCAG 2.5.3, 3.2.4).
 */
export function Brand({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      className={cn("flex min-w-0 items-center gap-2.5 rounded-md", className)}
    >
      <span className="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold">
        K<span className="sr-only">,</span>
      </span>{" "}
      <span className="sidebar-collapsed:sr-only truncate text-sm font-semibold">
        Kiganto OS <span className="sr-only">home</span>
      </span>
    </Link>
  );
}

/**
 * The Inbox unread dot (docs/09 §2 "Inbox •3"; P1-T19 with P1-T11's
 * useUnreadCount). Shown only when the count is above 0. While the count is
 * loading, after a failed load or outside the provider it is null and nothing
 * shows, never a 0 (G-10). The hook counts at most 100 rows, so 100 reads
 * "100+". The link is named "Inbox 3 unread": its visible text first.
 */
export function unreadText(count: number): string {
  return count >= 100 ? "100+" : String(count);
}

function UnreadDot({ count }: { count: number }) {
  const text = unreadText(count);
  return (
    <span
      data-unread={text}
      className="bg-primary text-primary-foreground sidebar-collapsed:absolute sidebar-collapsed:top-1 sidebar-collapsed:right-1 sidebar-collapsed:size-2 sidebar-collapsed:min-w-0 sidebar-collapsed:p-0 ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-medium tabular-nums"
    >
      <span aria-hidden="true" className="sidebar-collapsed:sr-only">
        {text}
      </span>
      <span className="sr-only">{`${text} unread`}</span>
    </span>
  );
}

function SidebarLink({
  link,
  current,
  collapsed,
  unread = null,
  waiting = 0,
  part = false,
}: {
  link: NavLink;
  current: boolean;
  collapsed: boolean;
  /** Inbox only: the unread count, or null when it is not known. */
  unread?: number | null;
  /** Every other entry: remarks and alerts there that wait for me; 0 also while unknown, and shows nothing. */
  waiting?: number;
  /** A part of the branch above it. */
  part?: boolean;
}) {
  const Icon = NAV_ICONS[link.icon];
  const dot = unread !== null && unread > 0;
  const words = useId();
  return (
    <>
      <Link
        href={link.href}
        aria-current={current ? "page" : undefined}
        aria-describedby={waiting > 0 ? words : undefined}
        title={
          collapsed
            ? dot
              ? `${link.label}, ${unreadText(unread)} unread`
              : waiting > 0
                ? `${link.label}: ${waitingText(waiting)}`
                : link.label
            : undefined
        }
        className={cn(
          "relative flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors",
          part && "pl-6",
          "sidebar-collapsed:justify-center sidebar-collapsed:px-0",
          current
            ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
            : "text-sidebar-foreground hover:bg-accent hover:text-accent-foreground",
        )}
      >
        {link.branch ? (
          <BranchMark branch={link.branch} current={current} />
        ) : (
          <Icon aria-hidden="true" className="size-4 shrink-0" />
        )}
        <span className="sidebar-collapsed:sr-only truncate">{link.label}</span>
        {dot ? (
          <>
            {" "}
            <UnreadDot count={unread} />
          </>
        ) : waiting > 0 ? (
          <WaitingCount count={waiting} />
        ) : null}
      </Link>
      {waiting > 0 ? <WaitingWords id={words} count={waiting} /> : null}
    </>
  );
}

function SidebarGroup({
  entry,
  current,
  collapsed,
  unread,
  counts,
}: {
  entry: NavGroup;
  current: string | null;
  collapsed: boolean;
  unread: number | null;
  counts: ReadonlyMap<string, number>;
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
              unread={link.id === "inbox" ? unread : null}
              waiting={counts.get(link.href)}
            />
          </li>
        ))}
      </ul>
    </li>
  );
}

/**
 * A branch with parts (Kiganto Agency): it opens and closes, and its number is
 * all that waits in its parts. Closed, it is marked when the page is in it.
 */
function SidebarBranch({
  entry,
  branch,
  current,
  collapsed,
  counts,
}: {
  entry: NavGroup;
  branch: Branch;
  current: string | null;
  collapsed: boolean;
  counts: ReadonlyMap<string, number>;
}) {
  const [open, setOpen] = useState(true);
  const list = useId();
  const words = useId();
  const waiting = sumOf(counts, entry.items);
  const here = !open && entry.items.some(({ href }) => href === current);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={list}
        aria-current={here ? "true" : undefined}
        aria-describedby={waiting > 0 ? words : undefined}
        title={
          collapsed
            ? waiting > 0
              ? `${entry.label}: ${waitingText(waiting)}`
              : entry.label
            : undefined
        }
        onClick={() => setOpen(!open)}
        className={cn(
          "relative flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm transition-colors",
          "sidebar-collapsed:justify-center sidebar-collapsed:px-0",
          here
            ? "bg-sidebar-accent text-sidebar-accent-foreground font-medium"
            : "text-sidebar-foreground hover:bg-accent hover:text-accent-foreground",
        )}
      >
        <BranchMark branch={branch} current={here} />
        <span className="sidebar-collapsed:sr-only truncate">
          {entry.label}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "text-tertiary sidebar-collapsed:hidden size-4 shrink-0 transition-transform",
            !open && "-rotate-90",
          )}
        />
        {waiting > 0 ? <WaitingCount count={waiting} /> : null}
      </button>
      {waiting > 0 ? <WaitingWords id={words} count={waiting} /> : null}
      <ul
        id={list}
        hidden={!open}
        aria-label={entry.label}
        className="mt-0.5 flex flex-col gap-0.5"
      >
        {entry.items.map((link) => (
          <li key={link.id}>
            <SidebarLink
              link={link}
              current={link.href === current}
              collapsed={collapsed}
              waiting={counts.get(link.href)}
              part
            />
          </li>
        ))}
      </ul>
    </>
  );
}

/**
 * The sidebar (docs/09 §1 and §2): only the modules the person's role can
 * open (lib/nav.ts, from docs/04 §3). 240 px, folded to 56 px on request; the
 * choice is kept on this device. Hidden below the md breakpoint, where
 * MobileNav takes over. A convenience only: RLS decides what each page shows.
 */
export function Sidebar({ entries }: { entries: NavEntry[] }) {
  const current = activeHref(usePlacePath(), entries);
  const collapsed = useSyncExternalStore(
    subscribeToRoot,
    isSidebarCollapsed,
    notCollapsedOnServer,
  );
  const unread = useUnreadCount();
  const counts = useMenuCounts();

  return (
    <aside className="bg-sidebar sidebar-collapsed:w-14 sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r transition-[width] md:flex">
      <div className="sidebar-collapsed:justify-center sidebar-collapsed:px-0 flex h-14 shrink-0 items-center border-b px-3">
        <Brand />
      </div>
      <nav
        aria-label="Main"
        className="sidebar-collapsed:px-1.5 relative flex-1 overflow-y-auto px-2 py-3"
      >
        <ul className="flex flex-col gap-0.5">
          {entries.map((entry, at) => {
            // A little air before the first branch and after the last one.
            const apart =
              at > 0 &&
              Boolean(entry.branch) !== Boolean(entries[at - 1].branch);
            if (isNavGroup(entry) && entry.branch)
              return (
                <li key={entry.id} className={cn(apart && "mt-4")}>
                  <SidebarBranch
                    entry={entry}
                    branch={entry.branch}
                    current={current}
                    collapsed={collapsed}
                    counts={counts}
                  />
                </li>
              );
            return isNavGroup(entry) ? (
              <SidebarGroup
                key={entry.id}
                entry={entry}
                current={current}
                collapsed={collapsed}
                unread={unread}
                counts={counts}
              />
            ) : (
              <li key={entry.id} className={cn(apart && "mt-4")}>
                <SidebarLink
                  link={entry}
                  current={entry.href === current}
                  collapsed={collapsed}
                  unread={entry.id === "inbox" ? unread : null}
                  waiting={counts.get(entry.href)}
                />
              </li>
            );
          })}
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
