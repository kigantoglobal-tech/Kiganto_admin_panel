"use client";

import {
  ChevronDown,
  Ellipsis,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import Link from "next/link";
import {
  Fragment,
  type ReactNode,
  useId,
  useState,
  useSyncExternalStore,
} from "react";
import { useUnreadCount } from "@/components/notifications";
import {
  activeHref,
  isNavGroup,
  type NavEntry,
  type NavGroup,
  type NavLink,
} from "@/lib/nav";
import { cn } from "@/lib/utils";
import { usePlacePath } from "./branch-page";
import { BranchMark } from "./BranchMark";
import { sumOf } from "./menu-counts";
import {
  MENU_NUMBER,
  useMenuCounts,
  WaitingCount,
  waitingText,
  WaitingWords,
} from "./MenuCounts";
import { NavMark } from "./NavMark";
import {
  isSidebarCollapsed,
  setSidebarCollapsed,
  subscribeToRoot,
} from "./theme";

const notCollapsedOnServer = () => false;

/**
 * The Inbox's unread number (docs/09 §2; P1-T19 with P1-T11's
 * useUnreadCount). Shown only when the count is above 0. While the count is
 * loading, after a failed load or outside the provider it is null and nothing
 * shows, never a 0 (G-10). The hook counts at most 100 rows, so 100 reads
 * "100+". The link is named "Inbox 3 unread": its visible text first.
 */
export function unreadText(count: number): string {
  return count >= 100 ? "100+" : String(count);
}

function UnreadNumber({ count }: { count: number }) {
  const text = unreadText(count);
  return (
    <span data-unread={text} className={MENU_NUMBER}>
      <span aria-hidden="true" className="sidebar-collapsed:sr-only">
        {text}
      </span>
      <span className="sr-only">{`${text} unread`}</span>
    </span>
  );
}

/** What every line of the menu needs to know. */
interface MenuState {
  /** The href of the current page. */
  current: string | null;
  collapsed: boolean;
  /** The Inbox's unread count, or null when it is not known. */
  unread: number | null;
  /** By href: remarks and alerts that wait for me; no entry also while unknown. */
  counts: ReadonlyMap<string, number>;
}

/** One line of the menu: 34 px, 44 on touch, the current page tinted. */
const line = (current: boolean) =>
  cn(
    "relative flex h-8.5 w-full items-center gap-2.5 rounded-md pr-1.5 pl-2.5 text-left text-sm font-medium transition-colors pointer-coarse:h-11",
    "sidebar-collapsed:justify-center sidebar-collapsed:px-0",
    current
      ? "bg-sidebar-accent text-sidebar-accent-foreground"
      : "text-sidebar-foreground hover:bg-surface-2",
  );

function SidebarLink({
  link,
  menu,
  part = false,
}: {
  link: NavLink;
  menu: MenuState;
  /** A part of the branch above it. */
  part?: boolean;
}) {
  const { collapsed } = menu;
  const current = link.href === menu.current;
  const inbox = link.id === "inbox";
  const unread = inbox ? (menu.unread ?? 0) : 0;
  const waiting = inbox ? 0 : (menu.counts.get(link.href) ?? 0);
  const words = useId();
  return (
    <>
      <Link
        href={link.href}
        aria-current={current ? "page" : undefined}
        aria-describedby={waiting > 0 ? words : undefined}
        title={
          collapsed
            ? unread > 0
              ? `${link.label}, ${unreadText(unread)} unread`
              : waiting > 0
                ? `${link.label}: ${waitingText(waiting)}`
                : link.label
            : undefined
        }
        className={cn(
          line(current),
          part && "pl-6",
          link.under && "h-7.5 pl-10 text-[13px]",
        )}
      >
        <NavMark link={link} current={current} small={Boolean(link.under)} />
        <span className="sidebar-collapsed:sr-only truncate">{link.label}</span>
        {unread > 0 ? (
          <>
            {" "}
            <UnreadNumber count={unread} />
          </>
        ) : waiting > 0 ? (
          <WaitingCount count={waiting} />
        ) : null}
      </Link>
      {waiting > 0 ? <WaitingWords id={words} count={waiting} /> : null}
    </>
  );
}

function LinkItems({
  links,
  menu,
  part,
}: {
  links: readonly NavLink[];
  menu: MenuState;
  part?: boolean;
}) {
  return links.map((link) => (
    <li key={link.id}>
      <SidebarLink link={link} menu={menu} part={part} />
    </li>
  ));
}

/**
 * A line that opens and closes a list: a branch with parts (Kiganto Agency),
 * or "More" at the end of a group. Its number is all that waits in the list.
 * Closed, it is marked when the page is in it.
 */
function Fold({
  label,
  within,
  mark,
  links,
  menu,
  startsOpen,
}: {
  label: string;
  /** For "More": the group, which only a screen reader needs to hear. */
  within?: string;
  mark: (here: boolean) => ReactNode;
  links: readonly NavLink[];
  menu: MenuState;
  startsOpen: boolean;
}) {
  // Until somebody presses it, it is open where the page is.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const has = links.some(({ href }) => href === menu.current);
  const open = chosen ?? (startsOpen || has);
  const here = !open && has;
  const waiting = sumOf(menu.counts, links);
  const list = useId();
  const words = useId();
  const name = within ? `${label} in ${within}` : label;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={list}
        aria-current={here ? "true" : undefined}
        aria-describedby={waiting > 0 ? words : undefined}
        title={
          menu.collapsed
            ? waiting > 0
              ? `${name}: ${waitingText(waiting)}`
              : name
            : undefined
        }
        onClick={() => setChosen(!open)}
        className={line(here)}
      >
        {mark(here)}
        <span className="sidebar-collapsed:sr-only truncate">
          {label}
          {within ? (
            <>
              {" "}
              <span className="sr-only">in {within}</span>
            </>
          ) : null}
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
        aria-label={name}
        className="mt-0.5 flex flex-col gap-0.5"
      >
        <LinkItems links={links} menu={menu} part={!within} />
      </ul>
    </>
  );
}

function SidebarGroup({ entry, menu }: { entry: NavGroup; menu: MenuState }) {
  const headingId = useId();
  const more = entry.items.filter((link) => link.more);
  return (
    <li className="mt-4 first:mt-0">
      <div
        id={headingId}
        className="text-tertiary sidebar-collapsed:sr-only px-2.5 pb-1 text-xs font-medium"
      >
        {entry.label}
      </div>
      <ul aria-labelledby={headingId} className="flex flex-col gap-0.5">
        <LinkItems links={entry.items.filter((l) => !l.more)} menu={menu} />
        {more.length > 0 ? (
          <li>
            <Fold
              label="More"
              within={entry.label}
              mark={() => (
                <span
                  aria-hidden="true"
                  className="bg-accent text-muted-foreground flex size-5.5 shrink-0 items-center justify-center rounded-md"
                >
                  <Ellipsis className="size-3.5" />
                </span>
              )}
              links={more}
              menu={menu}
              startsOpen={false}
            />
          </li>
        ) : null}
      </ul>
    </li>
  );
}

/**
 * The menu (docs/09 §2): only the modules the person's role can open
 * (lib/nav.ts, from docs/04 §3), under the headings of the prototype, with the
 * four branches between them. 232 px below the top bar, folded to 56 px on
 * request; the choice is kept on this device. Hidden below the md breakpoint,
 * where MobileNav takes over. A convenience only: RLS decides what each page
 * shows.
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
  const menu: MenuState = { current, collapsed, unread, counts };

  return (
    <aside className="bg-sidebar sidebar-collapsed:w-14 sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-58 shrink-0 flex-col border-r transition-[width] md:flex">
      <nav
        aria-label="Main"
        className="sidebar-collapsed:px-1.5 relative flex-1 overflow-y-auto px-2.5 py-3.5"
      >
        <ul className="flex flex-col gap-0.5">
          {entries.map((entry, at) => {
            // The branches have no heading: a little air before the first one.
            const apart = entry.branch && at > 0 && !entries[at - 1].branch;
            if (!isNavGroup(entry))
              return (
                <li key={entry.id} className={cn(apart && "mt-4")}>
                  <SidebarLink link={entry} menu={menu} />
                </li>
              );
            const { branch } = entry;
            return (
              <Fragment key={entry.id}>
                {branch ? (
                  <li className={cn(apart && "mt-4")}>
                    <Fold
                      label={entry.label}
                      mark={(here) => (
                        <BranchMark branch={branch} current={here} />
                      )}
                      links={entry.items}
                      menu={menu}
                      startsOpen
                    />
                  </li>
                ) : (
                  <SidebarGroup entry={entry} menu={menu} />
                )}
              </Fragment>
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
          className="text-muted-foreground hover:bg-surface-2 hover:text-foreground flex size-8.5 items-center justify-center rounded-md pointer-coarse:size-11"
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
