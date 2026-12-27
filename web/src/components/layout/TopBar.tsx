"use client";

import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { RemarksButton } from "@/components/threads/RemarksList";
import { breadcrumbs, type NavEntry } from "@/lib/nav";
import { ShortcutHint } from "./CommandPalette";
import type { ShellPerson } from "./shell-types";
import { ThemeToggle } from "./ThemeToggle";
import { UserMenu } from "./UserMenu";

/**
 * The top bar (docs/09 §2): the page title with its breadcrumbs, the ⌘K search, the theme
 * switch and the account menu. The remarks list and the notification bell
 * join it with their own tasks (P1-T1x).
 */
export function TopBar({
  entries,
  person,
  onOpenSearch,
  remarks = false,
}: {
  entries: NavEntry[];
  person: ShellPerson;
  onOpenSearch: () => void;
  /** The Remarks list button (P1-T10); needs the remarks layer above. */
  remarks?: boolean;
}) {
  const crumbs = breadcrumbs(usePathname(), entries);

  return (
    <header className="bg-background/95 supports-backdrop-filter:bg-background/80 sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b px-4 backdrop-blur md:px-6">
      {/* Named by its own text, "K, Kiganto OS home": the name starts with
          the "K" it shows (WCAG 2.5.3). */}
      <Link
        href="/"
        className="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold md:hidden"
      >
        K<span className="sr-only">, Kiganto OS home</span>
      </Link>
      {crumbs.length === 1 ? (
        <p className="min-w-0 flex-1 truncate text-sm font-medium">
          {crumbs[0].label}
        </p>
      ) : (
        <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
          <ol className="flex min-w-0 items-center gap-1.5 text-sm">
            {crumbs.map((crumb) =>
              crumb.href ? (
                <li
                  key={crumb.label}
                  className="text-muted-foreground flex min-w-0 items-center gap-1.5"
                >
                  <Link
                    href={crumb.href}
                    className="truncate underline-offset-4 hover:underline"
                  >
                    {crumb.label}
                  </Link>
                  <ChevronRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0"
                  />
                </li>
              ) : (
                <li
                  key={crumb.label}
                  aria-current="page"
                  className="truncate font-medium"
                >
                  {crumb.label}
                </li>
              ),
            )}
          </ol>
        </nav>
      )}
      {/* Named by its own text, "Search", which stays for screen readers when
          only the icon shows; the shortcut hint is aria-hidden and
          aria-keyshortcuts carries it (WCAG 2.5.3). */}
      <button
        type="button"
        onClick={onOpenSearch}
        aria-keyshortcuts="Control+K Meta+K"
        className="text-muted-foreground hover:bg-accent hover:text-accent-foreground bg-card flex h-9 items-center gap-2 rounded-lg border px-2.5 text-sm sm:w-64"
      >
        <Search aria-hidden="true" className="size-4 shrink-0" />
        <span className="sr-only sm:not-sr-only sm:flex-1 sm:text-left">
          Search
        </span>
        <ShortcutHint className="hidden sm:inline" />
      </button>
      {remarks ? <RemarksButton /> : null}
      {remarks ? <NotificationBell /> : null}
      <ThemeToggle className="hidden md:inline-flex" />
      <div className="hidden text-right lg:block">
        <p className="max-w-48 truncate text-sm leading-tight font-medium">
          {person.name}
        </p>
        <p className="text-muted-foreground max-w-48 truncate text-xs leading-tight">
          {person.roleLabel}
        </p>
      </div>
      <UserMenu person={person} />
    </header>
  );
}
