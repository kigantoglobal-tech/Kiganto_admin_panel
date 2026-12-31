"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useEffectEvent, useState } from "react";
import { AlertPopover, AlertsProvider } from "@/components/alerts";
import { NotificationsProvider } from "@/components/notifications/NotificationsProvider";
import { LiveUpdates } from "@/components/live/LiveUpdates";
import {
  PopoverProvider,
  type Viewer,
} from "@/components/threads/PopoverProvider";
import { flattenNav, type NavEntry } from "@/lib/nav";
import { CommandPalette, paletteActions } from "./CommandPalette";
import { ConnectionBanner } from "./ConnectionBanner";
import { Crumbs } from "./Crumbs";
import { MobileNav } from "./MobileNav";
import { MenuCountsProvider } from "./MenuCounts";
import type { ShellPerson } from "./shell-types";
import { Shortcuts } from "./Shortcuts";
import { Sidebar } from "./Sidebar";
import { TopBar } from "./TopBar";
import { WayBack } from "./WayBack";

/** True for ⌘K on a Mac and Ctrl+K elsewhere. */
export function isPaletteShortcut(event: KeyboardEvent): boolean {
  return (
    (event.metaKey || event.ctrlKey) &&
    !event.altKey &&
    !event.shiftKey &&
    event.key.toLowerCase() === "k"
  );
}

/**
 * The signed-in frame (docs/09 §2): the top bar over the whole width, below it
 * the menu and the page, the bottom bar on phones, the ⌘K palette and the keyboard shortcuts. Built by app/(app)/layout.tsx from the person's
 * role; it receives only the nav for that role and a few display fields.
 */
export function AppShell({
  entries,
  person,
  viewer,
  children,
}: {
  entries: NavEntry[];
  person: ShellPerson;
  /** Who the remarks layer acts for (P1-T10); without it the shell has no remarks (unit tests). */
  viewer?: Viewer;
  children: ReactNode;
}) {
  const [searching, setSearching] = useState(false);
  // Get started "See every page you can open" (/?tour=1): the search window
  // lists them all. Closing it takes the mark out of the address.
  const router = useRouter();
  const showPages = useSearchParams().get("tour") === "1";
  const paletteOpen = searching || showPages;
  const setPaletteOpen = (open: boolean) => {
    setSearching(open);
    if (!open && showPages) router.replace("/", { scroll: false });
  };
  const [listingKeys, setListingKeys] = useState(false);
  // The Inbox is a messenger over the whole content area (docs/03 §4): no page padding.
  const fullBleed = usePathname() === "/inbox";

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (!isPaletteShortcut(event)) return;
    event.preventDefault();
    setPaletteOpen(!paletteOpen);
  });
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const frame = (
    <div className="flex w-full flex-1 flex-col">
      <a
        href="#main"
        className="bg-primary text-primary-foreground sr-only z-50 rounded-md px-3 py-2 text-sm focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <TopBar
        person={person}
        onOpenSearch={() => setPaletteOpen(true)}
        remarks={viewer !== undefined}
      />
      <div className="flex min-w-0 flex-1">
        <Sidebar entries={entries} />
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Under the top bar, also after scrolling. */}
          <div className="sticky top-14 z-20">
            <ConnectionBanner />
          </div>
          <main
            id="main"
            tabIndex={-1}
            data-bleed={fullBleed ? "" : undefined}
            className={
              fullBleed
                ? "flex min-h-0 w-full flex-1 flex-col pb-16 outline-none md:pb-0"
                : "relative mx-auto w-full max-w-[1320px] flex-1 px-[clamp(16px,3vw,40px)] pt-2 pb-24 outline-none md:pb-20"
            }
          >
            {/* A row of its own, also while it is empty: the line can touch
                nothing, and the page does not move when it comes. */}
            <div
              data-page-top=""
              className={
                fullBleed
                  ? "contents"
                  : "mb-1 flex min-h-4 flex-wrap items-center justify-between gap-x-4 gap-y-1 has-[nav]:mb-3 has-[nav]:min-h-5 has-[nav]:pt-1"
              }
            >
              <Crumbs entries={entries} />
              {viewer ? (
                <LiveUpdates role={viewer.role} personId={viewer.personId} />
              ) : null}
            </div>
            {children}
          </main>
        </div>
      </div>
      <MobileNav entries={entries} person={person} />
      {viewer ? <WayBack personId={viewer.personId} /> : null}
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        pages={flattenNav(entries)}
        actions={paletteActions(viewer?.role, () => setListingKeys(true))}
      />
      <Shortcuts
        entries={entries}
        role={viewer?.role}
        open={listingKeys}
        onOpenChange={setListingKeys}
      />
    </div>
  );
  return viewer ? (
    <PopoverProvider viewer={viewer}>
      <AlertsProvider>
        <NotificationsProvider>
          <MenuCountsProvider entries={entries}>{frame}</MenuCountsProvider>
          <AlertPopover />
        </NotificationsProvider>
      </AlertsProvider>
    </PopoverProvider>
  ) : (
    frame
  );
}
