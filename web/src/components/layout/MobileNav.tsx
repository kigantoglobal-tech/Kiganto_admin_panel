"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Ellipsis, Settings, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { SignOutButton } from "@/app/auth/signout/sign-out-button";
import { useUnreadCount } from "@/components/notifications";
import {
  activeHref,
  flattenNav,
  isNavGroup,
  type NavEntry,
  type NavLink,
} from "@/lib/nav";
import { cn } from "@/lib/utils";
import { usePlacePath } from "./branch-page";
import { BranchMark } from "./BranchMark";
import { sumOf } from "./menu-counts";
import { useMenuCounts, WaitingCount, WaitingWords } from "./MenuCounts";
import { NAV_ICONS } from "./nav-icons";
import { unreadText } from "./Sidebar";
import type { ShellPerson } from "./shell-types";
import { ThemeToggle } from "./ThemeToggle";

/** The bottom bar (docs/09 §3 Mobile): Home, Inbox, Tasks, Update, then More. */
const QUICK: readonly { id: string; label: string }[] = [
  { id: "home", label: "Home" },
  { id: "inbox", label: "Inbox" },
  { id: "tasks", label: "Tasks" },
  { id: "updates", label: "Update" },
];

/** The quick links this person has, in bar order, with the bar's short labels. */
export function quickLinks(entries: readonly NavEntry[]): NavLink[] {
  const links = flattenNav(entries);
  return QUICK.flatMap(({ id, label }) => {
    const link = links.find((candidate) => candidate.id === id);
    return link ? [{ ...link, label }] : [];
  });
}

const barItem =
  "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-md py-1.5 text-[11px] font-medium";

/**
 * Below the md breakpoint the sidebar becomes a bottom bar; More opens every
 * page the role has (the same list as the sidebar), Settings, the theme and
 * Sign out.
 */
export function MobileNav({
  entries,
  person,
}: {
  entries: NavEntry[];
  person: ShellPerson;
}) {
  const current = activeHref(usePlacePath(), entries);
  const [open, setOpen] = useState(false);
  // P1-T19 review I-6: the Inbox's unread count on the bar too (null while
  // unknown: nothing shows, never a 0, G-10).
  const unread = useUnreadCount();
  const counts = useMenuCounts();

  return (
    <nav
      aria-label="Quick links"
      className="bg-card fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="flex items-stretch gap-1 px-2 py-1">
        {quickLinks(entries).map((link) => {
          const Icon = NAV_ICONS[link.icon];
          const isCurrent = link.href === current;
          return (
            <li key={link.id} className="flex flex-1">
              <Link
                href={link.href}
                aria-current={isCurrent ? "page" : undefined}
                className={cn(
                  barItem,
                  isCurrent ? "text-link bg-selected" : "text-muted-foreground",
                )}
              >
                <span className="relative">
                  <Icon aria-hidden="true" className="size-5" />
                  {link.id === "inbox" && unread !== null && unread > 0 ? (
                    <span
                      data-unread={unreadText(unread)}
                      aria-hidden="true"
                      className="bg-primary text-primary-foreground absolute -top-1.5 left-3 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-medium tabular-nums"
                    >
                      {unreadText(unread)}
                    </span>
                  ) : null}
                </span>
                <span className="truncate">{link.label}</span>
                {link.id === "inbox" && unread !== null && unread > 0 ? (
                  <>
                    {" "}
                    <span className="sr-only">{`${unreadText(unread)} unread`}</span>
                  </>
                ) : null}
              </Link>
            </li>
          );
        })}
        <li className="flex flex-1">
          <Dialog.Root open={open} onOpenChange={setOpen}>
            <Dialog.Trigger className={cn(barItem, "text-muted-foreground")}>
              <Ellipsis aria-hidden="true" className="size-5" />
              <span>More</span>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
              <Dialog.Popup className="bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex max-h-[90dvh] flex-col rounded-t-2xl border-t shadow-xl transition-transform outline-none data-ending-style:translate-y-full data-starting-style:translate-y-full">
                <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
                  <div className="min-w-0">
                    <Dialog.Title className="text-base font-semibold">
                      All pages
                    </Dialog.Title>
                    <Dialog.Description className="text-muted-foreground truncate text-xs">
                      {person.name}, {person.roleLabel}
                    </Dialog.Description>
                  </div>
                  <Dialog.Close
                    aria-label="Close"
                    className="hover:bg-accent flex size-9 items-center justify-center rounded-md"
                  >
                    <X aria-hidden="true" className="size-4" />
                  </Dialog.Close>
                </div>
                <div className="relative flex-1 overflow-y-auto px-2 py-2">
                  {entries.map((entry) => {
                    const links = isNavGroup(entry) ? entry.items : [entry];
                    const inBranch = isNavGroup(entry) && entry.branch;
                    const sum = inBranch ? sumOf(counts, links) : 0;
                    return (
                      <div key={entry.id} className="py-1">
                        {isNavGroup(entry) ? (
                          <div
                            id={`more-${entry.id}`}
                            className={
                              entry.branch
                                ? "flex h-11 items-center gap-3 px-2.5 text-sm"
                                : "text-tertiary px-2.5 pt-2 pb-1 text-xs font-medium"
                            }
                          >
                            {entry.branch ? (
                              <BranchMark branch={entry.branch} />
                            ) : null}
                            {entry.label}
                            {sum > 0 ? <WaitingCount count={sum} /> : null}
                          </div>
                        ) : null}
                        <ul
                          aria-labelledby={
                            isNavGroup(entry) ? `more-${entry.id}` : undefined
                          }
                        >
                          {links.map((link) => {
                            const Icon = NAV_ICONS[link.icon];
                            const waiting = counts.get(link.href);
                            return (
                              <li key={link.id}>
                                <Link
                                  href={link.href}
                                  onClick={() => setOpen(false)}
                                  aria-describedby={
                                    waiting
                                      ? `more-waiting-${link.id}`
                                      : undefined
                                  }
                                  aria-current={
                                    link.href === current ? "page" : undefined
                                  }
                                  className={cn(
                                    "flex h-11 items-center gap-3 rounded-md px-2.5 text-sm",
                                    inBranch && "pl-7",
                                    link.href === current
                                      ? "bg-selected text-link font-medium"
                                      : "hover:bg-accent",
                                  )}
                                >
                                  {link.branch ? (
                                    <BranchMark
                                      branch={link.branch}
                                      current={link.href === current}
                                    />
                                  ) : (
                                    <Icon
                                      aria-hidden="true"
                                      className="size-4"
                                    />
                                  )}
                                  {link.label}
                                  {waiting ? (
                                    <WaitingCount count={waiting} />
                                  ) : null}
                                </Link>
                                {waiting ? (
                                  <WaitingWords
                                    id={`more-waiting-${link.id}`}
                                    count={waiting}
                                  />
                                ) : null}
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2 border-t px-3 py-3">
                  <Link
                    href="/settings"
                    onClick={() => setOpen(false)}
                    className="hover:bg-accent flex h-9 items-center gap-2 rounded-md px-2.5 text-sm"
                  >
                    <Settings aria-hidden="true" className="size-4" />
                    Settings
                  </Link>
                  <ThemeToggle />
                  <div className="ml-auto">
                    <SignOutButton />
                  </div>
                </div>
              </Dialog.Popup>
            </Dialog.Portal>
          </Dialog.Root>
        </li>
      </ul>
    </nav>
  );
}
