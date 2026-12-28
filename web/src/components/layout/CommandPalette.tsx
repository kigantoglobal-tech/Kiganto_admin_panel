"use client";

import { Dialog } from "@base-ui/react/dialog";
import {
  Briefcase,
  CornerDownLeft,
  Inbox,
  Keyboard,
  type LucideIcon,
  MessageSquare,
  NotebookPen,
  Search,
  SquareCheckBig,
  Target,
  UserPlus,
  UserRound,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { writesDailyUpdates } from "@/app/(app)/updates/_lib/access";
import { StatusChip } from "@/components/data/StatusChip";
import { type AppRole, isEnumValue, roleLabel } from "@/lib/enums";
import type { NavLink } from "@/lib/nav";
import { remarksButton } from "@/lib/shortcuts";
import { isTop } from "@/lib/top";
import { cn } from "@/lib/utils";
import { NAV_ICONS } from "./nav-icons";
import { searchRecords } from "./search-action";
import {
  KIND_LABELS,
  MAX_QUERY,
  MIN_QUERY,
  SEARCH_KINDS,
  type SearchKind,
  type SearchResponse,
  type SearchResult,
} from "./search-results";
import { filesTasks, NEW_TASK, openRemarks } from "./Shortcuts";

/** Wait this long after the last key before asking the server. */
export const SEARCH_DEBOUNCE_MS = 200;

interface Option {
  key: string;
  group: string;
  /** The page it opens; without one, `run` does it here. */
  href?: string;
  run?: () => void;
  label: string;
  /** A short code shown before the label (task key, lead code). */
  code?: string;
  detail?: string | null;
  icon: LucideIcon;
  chip?: ReactNode;
}

const KIND_ICONS: Readonly<Record<SearchKind, LucideIcon>> = {
  brand: Briefcase,
  task: SquareCheckBig,
  person: UserRound,
  opportunity: Target,
};

function chipFor(result: SearchResult): ReactNode {
  const { kind, status } = result;
  if (status === null) return null;
  if (kind === "brand" && isEnumValue("brand_status", status))
    return <StatusChip enumName="brand_status" value={status} />;
  if (kind === "task" && isEnumValue("task_status", status))
    return <StatusChip enumName="task_status" value={status} />;
  if (kind === "opportunity" && isEnumValue("opp_stage", status))
    return <StatusChip enumName="opp_stage" value={status} />;
  return null;
}

function recordOption(result: SearchResult): Option {
  const base = {
    key: `${result.kind}:${result.id}`,
    group: KIND_LABELS[result.kind],
    href: result.href,
    label: result.label,
    icon: KIND_ICONS[result.kind],
    chip: chipFor(result),
  };
  switch (result.kind) {
    case "task":
    case "opportunity":
      return { ...base, code: result.ref };
    case "person":
      return {
        ...base,
        detail: [
          result.detail,
          result.status && isEnumValue("app_role", result.status)
            ? roleLabel(result.status)
            : null,
        ]
          .filter(Boolean)
          .join(", "),
      };
    case "brand":
      return { ...base, detail: result.detail };
  }
}

function pageOptions(pages: readonly NavLink[], needle: string): Option[] {
  const says = (name: string | undefined) =>
    name?.toLowerCase().includes(needle.toLowerCase()) ?? false;
  return pages
    .filter((page) => says(page.label) || says(page.also))
    .map((page) => ({
      key: `page:${page.id}`,
      group: "Pages",
      href: page.href,
      label: page.label,
      // Found by its other name: say it, or the row looks wrong.
      detail: says(page.label) ? null : page.also,
      icon: NAV_ICONS[page.icon],
    }));
}

/**
 * Things to do from the palette, by role (docs/09 §3): a page to open, or
 * something that happens on the page the person is on. `offered` leaves an
 * action out where it could do nothing.
 */
export interface PaletteAction {
  id: string;
  label: string;
  icon: LucideIcon;
  href?: string;
  run?: () => void;
  offered?: () => boolean;
}
export function paletteActions(
  role: AppRole | null | undefined,
  listShortcuts: () => void,
): PaletteAction[] {
  if (!role) return [];
  return [
    ...(filesTasks(role)
      ? [
          {
            id: "new_task",
            label: "New task",
            icon: SquareCheckBig,
            href: NEW_TASK,
          },
        ]
      : []),
    // The Founder and the Business Head owe none, so nothing offers it to them.
    ...(writesDailyUpdates(role) && !isTop(role)
      ? [
          {
            id: "daily_update",
            label: "Write daily update",
            icon: NotebookPen,
            href: "/updates?view=mine",
          },
        ]
      : []),
    {
      id: "new_remark",
      label: "New remark on this page",
      icon: MessageSquare,
      run: () => void openRemarks(null),
      offered: () => remarksButton(null) !== null,
    },
    { id: "inbox", label: "Go to inbox", icon: Inbox, href: "/inbox" },
    ...(role === "hr" || isTop(role)
      ? [
          {
            id: "new_joiner",
            label: "New joiner",
            icon: UserPlus,
            href: "/people?joiner=new",
          },
        ]
      : []),
    {
      id: "shortcuts",
      label: "Keyboard shortcuts",
      icon: Keyboard,
      run: listShortcuts,
    },
  ];
}

function actionOptions(
  actions: readonly PaletteAction[],
  needle: string,
): Option[] {
  return actions
    .filter(
      (action) =>
        (needle === "" ||
          action.label.toLowerCase().includes(needle.toLowerCase())) &&
        (action.offered?.() ?? true),
    )
    .map((action) => ({
      key: `action:${action.id}`,
      group: "Actions",
      href: action.href,
      run: action.run,
      label: action.label,
      icon: action.icon,
    }));
}

type Remote = { query: string; response: SearchResponse };

function useIsMac(): boolean {
  const [isMac, setIsMac] = useState(false);
  useEffect(() => {
    // After hydration only, so the server and first client render agree.
    const id = window.setTimeout(
      () => setIsMac(/Mac|iPhone|iPad/.test(navigator.userAgent)),
      0,
    );
    return () => window.clearTimeout(id);
  }, []);
  return isMac;
}

/** "⌘K" on Apple devices, "Ctrl K" elsewhere. */
export function ShortcutHint({ className }: { className?: string }) {
  const isMac = useIsMac();
  // A visual hint only: the control that shows it carries aria-keyshortcuts.
  return (
    <kbd
      aria-hidden="true"
      className={cn(
        "bg-muted text-muted-foreground rounded border px-1.5 py-0.5 font-sans text-[11px] font-medium",
        className,
      )}
    >
      {isMac ? "⌘K" : "Ctrl K"}
    </kbd>
  );
}

/**
 * The ⌘K / Ctrl+K palette (docs/09 §3): the person's pages, filtered here,
 * and brands, tasks, people and leads from the server search, which runs as
 * the person so RLS decides what is found. Keyboard: arrows move, Enter opens,
 * Esc closes.
 */
export function CommandPalette({
  open,
  onOpenChange,
  pages,
  actions = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pages: readonly NavLink[];
  /** Role actions shown above the pages (paletteActions). */
  actions?: readonly PaletteAction[];
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const statusId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<Remote | null>(null);
  const latest = useRef(0);

  const needle = query.trim();
  const searchable = needle.length >= MIN_QUERY && needle.length <= MAX_QUERY;

  useEffect(() => {
    if (!open || !searchable) return;
    const ticket = ++latest.current;
    const timer = window.setTimeout(() => {
      searchRecords(needle).then(
        (response) => {
          if (ticket === latest.current) setRemote({ query: needle, response });
        },
        () => {
          if (ticket === latest.current)
            setRemote({ query: needle, response: { status: "error" } });
        },
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [open, needle, searchable]);

  const answered =
    searchable && remote?.query === needle ? remote.response : null;
  const loading = searchable && answered === null;
  const results = answered?.status === "ok" ? answered.results : [];

  const options: Option[] = [
    ...(open ? actionOptions(actions, needle) : []),
    ...pageOptions(pages, needle),
    ...SEARCH_KINDS.flatMap((kind) =>
      results.filter((result) => result.kind === kind).map(recordOption),
    ),
  ];

  const activeIndex =
    options.length === 0 ? -1 : Math.min(active, options.length - 1);
  const optionId = (index: number) => `${listId}-option-${index}`;

  function reset() {
    setQuery("");
    setActive(0);
    setRemote(null);
    latest.current += 1;
  }

  function go(option: Option | undefined) {
    if (!option) return;
    onOpenChange(false);
    reset();
    if (option.href) router.push(option.href);
    // After the search window has closed, so the next one gets the focus.
    else if (option.run) window.setTimeout(option.run, 0);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (options.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((activeIndex + 1) % options.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((activeIndex - 1 + options.length) % options.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      setActive(0);
    } else if (event.key === "End") {
      event.preventDefault();
      setActive(options.length - 1);
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(options[activeIndex]);
    }
  }

  // Keep the highlighted option in view.
  useEffect(() => {
    if (activeIndex < 0) return;
    document
      .getElementById(optionId(activeIndex))
      ?.scrollIntoView?.({ block: "nearest" });
  });

  let message: string;
  if (needle.length > MAX_QUERY)
    message = `Search uses up to ${MAX_QUERY} characters.`;
  else if (!searchable)
    message =
      "Type 2 or more letters to search brands, tasks, people and leads.";
  else if (loading) message = "Searching…";
  else if (answered?.status === "error")
    message =
      "Search did not work this time. Pages are still listed. Try again in a moment.";
  else if (options.length === 0) message = `Nothing found for “${needle}”.`;
  else
    message = `${results.length} ${results.length === 1 ? "record" : "records"} found.`;

  // Group the options for display; indexes stay those of the flat list.
  const groups: { name: string; items: { option: Option; index: number }[] }[] =
    [];
  options.forEach((option, index) => {
    const last = groups[groups.length - 1];
    if (last && last.name === option.group) last.items.push({ option, index });
    else groups.push({ name: option.group, items: [{ option, index }] });
  });

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          initialFocus={inputRef}
          className="bg-popover text-popover-foreground fixed top-[12vh] left-1/2 z-50 flex max-h-[70vh] w-[min(40rem,calc(100%-2rem))] -translate-x-1/2 flex-col overflow-hidden rounded-xl border shadow-2xl transition-[opacity,scale] outline-none data-ending-style:scale-[0.98] data-ending-style:opacity-0 data-starting-style:scale-[0.98] data-starting-style:opacity-0"
        >
          <Dialog.Title className="sr-only">Search</Dialog.Title>
          <Dialog.Description className="sr-only">
            Search pages, brands, tasks, people and leads you can see. Use the
            arrow keys to move and Enter to open.
          </Dialog.Description>
          <div className="flex items-center gap-2 border-b px-3">
            <Search
              aria-hidden="true"
              className="text-muted-foreground size-4 shrink-0"
            />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-label="Search pages, brands, tasks, people and leads"
              aria-expanded={options.length > 0}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={
                activeIndex >= 0 ? optionId(activeIndex) : undefined
              }
              aria-describedby={statusId}
              autoComplete="off"
              spellCheck={false}
              maxLength={MAX_QUERY + 20}
              placeholder="Search pages, brands, tasks, people"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
              className="placeholder:text-muted-foreground h-12 min-w-0 flex-1 bg-transparent text-sm outline-none"
            />
            <kbd className="text-muted-foreground hidden rounded border px-1.5 py-0.5 text-[11px] sm:inline">
              Esc
            </kbd>
          </div>
          <div
            id={listId}
            role="listbox"
            aria-label="Results"
            className="flex-1 overflow-y-auto p-1.5"
          >
            {groups.map((group) => (
              <div
                key={group.name}
                role="group"
                aria-labelledby={`${listId}-${group.name}`}
                className="pb-1"
              >
                <div
                  id={`${listId}-${group.name}`}
                  className="text-tertiary px-2.5 pt-2 pb-1 text-xs font-medium"
                >
                  {group.name}
                </div>
                {group.items.map(({ option, index }) => {
                  const Icon = option.icon;
                  const isActive = index === activeIndex;
                  return (
                    <div
                      key={option.key}
                      id={optionId(index)}
                      role="option"
                      aria-selected={isActive}
                      onMouseMove={() => setActive(index)}
                      onClick={() => go(option)}
                      className={cn(
                        "flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm",
                        isActive && "bg-accent text-accent-foreground",
                      )}
                    >
                      <Icon
                        aria-hidden="true"
                        className="text-muted-foreground size-4 shrink-0"
                      />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate">
                          {option.code ? (
                            <span className="text-muted-foreground mr-1.5 font-mono text-xs">
                              {option.code}
                            </span>
                          ) : null}
                          {option.label}
                        </span>
                        {option.detail ? (
                          <span className="text-muted-foreground truncate text-xs">
                            {option.detail}
                          </span>
                        ) : null}
                      </span>
                      {option.chip}
                      {isActive ? (
                        <CornerDownLeft
                          aria-hidden="true"
                          className="text-muted-foreground size-3.5 shrink-0"
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <p
            id={statusId}
            role="status"
            className="text-muted-foreground border-t px-3 py-2 text-xs"
          >
            {message}
          </p>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
