"use client";

import { Search } from "lucide-react";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { RemarksButton } from "@/components/threads/RemarksList";
import { Brand } from "./Brand";
import { ShortcutHint } from "./CommandPalette";
import type { ShellPerson } from "./shell-types";
import { ThemeToggle } from "./ThemeToggle";
import { UserMenu } from "./UserMenu";

/**
 * The top bar (docs/09 §2), over the whole width: the product, then the ⌘K
 * search, who is signed in with the account menu, the theme, the remarks list
 * and the bell. The way to a record is above the page (Crumbs).
 */
export function TopBar({
  person,
  onOpenSearch,
  remarks = false,
}: {
  person: ShellPerson;
  onOpenSearch: () => void;
  /** The Remarks list button (P1-T10); needs the remarks layer above. */
  remarks?: boolean;
}) {
  return (
    <header className="bg-card/92 dark:bg-background/90 sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b px-4 backdrop-blur sm:gap-3">
      <div className="mr-auto min-w-0">
        <Brand />
      </div>
      {/* Named by its own text, "Search", which stays for screen readers when
          only the icon shows; the shortcut hint is aria-hidden and
          aria-keyshortcuts carries it (WCAG 2.5.3). */}
      <button
        type="button"
        onClick={onOpenSearch}
        aria-keyshortcuts="Control+K Meta+K"
        className="text-muted-foreground border-input hover:border-line hover:text-foreground bg-card flex h-8.5 shrink-0 items-center gap-2 rounded-lg border px-2 text-sm transition-colors sm:w-64 sm:px-2.5 pointer-coarse:h-10 pointer-coarse:min-w-10 pointer-coarse:justify-center"
      >
        <Search aria-hidden="true" className="size-4 shrink-0" />
        <span className="sr-only sm:not-sr-only sm:flex-1 sm:text-left">
          Search
        </span>
        <ShortcutHint className="hidden sm:inline" />
      </button>
      <div className="hidden text-right leading-tight lg:block">
        <p className="max-w-48 truncate text-[13px]">{person.name}</p>
        <p className="text-muted-foreground max-w-48 truncate text-[13px]">
          {person.roleLabel}
        </p>
      </div>
      <UserMenu person={person} />
      <ThemeToggle className="hidden md:inline-flex" />
      {remarks ? <RemarksButton /> : null}
      {remarks ? <NotificationBell /> : null}
    </header>
  );
}
