"use client";

import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useId, useSyncExternalStore } from "react";
import { tasksAccess } from "@/app/(app)/tasks/_lib/access";
import type { AppRole } from "@/lib/enums";
import { flattenNav, type NavEntry } from "@/lib/nav";
import {
  isGoing,
  isPageShortcut,
  remarksButton,
  setShortcutsOn,
  shortcutsOn,
  startGoing,
  stopGoing,
  subscribeToShortcuts,
} from "@/lib/shortcuts";

/** Pages that G and a letter open, by the id of their menu entry. */
const GO: Readonly<Record<string, string>> = {
  i: "inbox",
  h: "home",
  b: "brands",
};

/** Who files tasks has N (docs/04 §3); /tasks/new says no to everyone else. */
export const NEW_TASK = "/tasks/new";
export const filesTasks = (role: AppRole | null | undefined): boolean =>
  !!role && tasksAccess(role) === "work";

/** Opens the remarks of the row in focus, or of the page. False: nothing here takes one. */
export function openRemarks(from: Element | null): boolean {
  const button = remarksButton(from);
  button?.click();
  return button !== null;
}

export function useShortcutsOn(): boolean {
  return useSyncExternalStore(subscribeToShortcuts, shortcutsOn, () => true);
}

/** The switch, in the "?" window and in Settings. */
export function ShortcutSwitch() {
  const on = useShortcutsOn();
  return (
    <label className="flex items-start gap-2.5 text-sm">
      <input
        type="checkbox"
        checked={on}
        onChange={(event) => setShortcutsOn(event.target.checked)}
        className="mt-0.5 size-4 shrink-0"
      />
      <span>
        Use one-letter shortcuts
        <span className="text-muted-foreground block text-xs">
          For this device. The search shortcut always works.
        </span>
      </span>
    </label>
  );
}

function Keys({ keys }: { keys: readonly string[] }) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      {keys.map((key, index) => (
        <span key={key} className="flex items-center gap-1">
          {index > 0 ? (
            <span className="text-muted-foreground text-xs">then</span>
          ) : null}
          <kbd className="bg-muted min-w-6 rounded border px-1.5 py-0.5 text-center font-sans text-xs font-medium">
            {key}
          </kbd>
        </span>
      ))}
    </span>
  );
}

interface Line {
  keys: readonly string[];
  does: string;
}

/** The lines of the "?" window: only what works for this person. */
export function shortcutLines(
  entries: readonly NavEntry[],
  role: AppRole | null | undefined,
): { title: string; lines: Line[] }[] {
  const pages = flattenNav(entries);
  return [
    {
      title: "Anywhere",
      lines: [
        { keys: ["Ctrl K"], does: "Search, or ⌘K on a Mac" },
        ...Object.entries(GO).flatMap(([key, id]) => {
          const page = pages.find((link) => link.id === id);
          return page
            ? [{ keys: ["G", key.toUpperCase()], does: `Go to ${page.label}` }]
            : [];
        }),
        ...(filesTasks(role) ? [{ keys: ["N"], does: "New task" }] : []),
        {
          keys: ["C"],
          does: "Remarks on the row you are on, or on this page",
        },
        {
          keys: ["Alt ←"],
          does: "Back to where you were, or ⌘[ on a Mac",
        },
        { keys: ["Alt →"], does: "Forward again, or ⌘] on a Mac" },
        { keys: ["Esc"], does: "Close the window on top" },
        { keys: ["?"], does: "This list" },
      ],
    },
    {
      title: "In a remark window",
      lines: [
        { keys: ["Enter"], does: "Send" },
        { keys: ["Shift Enter"], does: "New line" },
        { keys: ["P"], does: "Pin the chat, when you are not typing" },
        { keys: ["Esc"], does: "Close, your text is kept" },
      ],
    },
    {
      title: "In the Inbox",
      lines: [
        { keys: ["J"], does: "Next conversation" },
        { keys: ["K"], does: "Previous conversation" },
        { keys: ["U"], does: "Mark as unread" },
      ],
    },
  ];
}

/**
 * The shortcuts of docs/09 §3 and the "?" window that lists them. They never
 * fire while somebody types, with a window or menu open, with Ctrl, Alt or
 * Meta, or while the switch is off (lib/shortcuts.ts).
 */
export function Shortcuts({
  entries,
  role,
  open,
  onOpenChange,
}: {
  entries: readonly NavEntry[];
  role: AppRole | null | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const headingId = useId();

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === "Shift") return;
    const going = isGoing(event);
    stopGoing();
    if (!isPageShortcut(event)) return;
    const key = event.key.toLowerCase();
    if (going && key in GO) {
      const page = flattenNav(entries).find((link) => link.id === GO[key]);
      if (!page) return;
      event.preventDefault();
      router.push(page.href);
    } else if (key === "g") {
      startGoing(event);
    } else if (key === "?") {
      event.preventDefault();
      onOpenChange(true);
    } else if (key === "n" && filesTasks(role)) {
      event.preventDefault();
      router.push(NEW_TASK);
    } else if (key === "c" && openRemarks(document.activeElement)) {
      event.preventDefault();
    }
  });
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup className="bg-popover text-popover-foreground fixed top-1/2 left-1/2 z-50 flex max-h-[85dvh] w-[min(28rem,calc(100%-2rem))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-xl border shadow-2xl transition-opacity outline-none data-ending-style:opacity-0 data-starting-style:opacity-0">
          <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
            <Dialog.Title className="text-base font-semibold">
              Keyboard shortcuts
            </Dialog.Title>
            <Dialog.Close
              aria-label="Close"
              className="hover:bg-accent flex size-9 items-center justify-center rounded-md"
            >
              <X aria-hidden="true" className="size-4" />
            </Dialog.Close>
          </div>
          <div
            role="region"
            aria-label="List of shortcuts"
            tabIndex={0}
            className="flex flex-col gap-4 overflow-y-auto px-4 py-3 focus-visible:ring-3 focus-visible:outline-none focus-visible:ring-inset"
          >
            {shortcutLines(entries, role).map((group, index) => (
              <section
                key={group.title}
                aria-labelledby={`${headingId}-${index}`}
              >
                <h3
                  id={`${headingId}-${index}`}
                  className="text-muted-foreground pb-1 text-xs font-medium"
                >
                  {group.title}
                </h3>
                <ul>
                  {group.lines.map((line) => (
                    <li
                      key={line.does}
                      className="flex min-h-8 items-center justify-between gap-4 text-sm"
                    >
                      <span>{line.does}</span>
                      <Keys keys={line.keys} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <div className="border-t px-4 py-3">
            <ShortcutSwitch />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
