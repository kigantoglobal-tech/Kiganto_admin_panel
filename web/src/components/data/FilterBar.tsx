"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
} from "react";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface FilterChoice {
  /** The key in the address. */
  name: string;
  label: string;
  options: readonly { id: string; label: string }[];
  /** What the address says now. */
  value: string | null;
  /** The choice that filters nothing, e.g. "All brands". */
  all?: string;
  /** For a choice that always has a value, such as the period: the one the page takes by itself. It stays out of the address and is not counted. */
  standard?: string;
}

/** Long enough for the next letter, or the next arrow key in a closed list. */
const WAIT = 300;

/**
 * The search and the filters above a list, as a plain GET form: everything is
 * in the address (docs/09 §3), and it takes effect by itself a moment after a
 * change. Without script it is sent with Enter or Apply filters. One choice
 * stands beside the search; two or more are behind "Filters (n)", where n is
 * how many of them are set.
 *
 * The page reads the values from `searchParams`, filters in the database, and
 * hands them back as `value`. What is beside it (SavedViews, New task) goes in
 * as children.
 */
export function FilterBar({
  action,
  label,
  keep = {},
  search,
  filters = [],
  found,
  children,
}: {
  /** The path of the page, without a question mark. */
  action: string;
  /** Names the form, e.g. "Filter the tasks". */
  label: string;
  /** What else in the address must stay: the tab, the view, the order. */
  keep?: Readonly<Record<string, string | null | undefined>>;
  search?: {
    /** What is searched, e.g. "Search task, brand or person". */
    label: string;
    value: string | null;
    /** The key in the address; "q" without it. */
    name?: string;
  };
  filters?: readonly FilterChoice[];
  /** How many there are now, e.g. "12 tasks". It is read out after a change. */
  found?: string;
  children?: ReactNode;
}) {
  const router = useRouter();
  const id = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const box = useRef<HTMLDetailsElement>(null);

  const searchName = search?.name ?? "q";
  const kept = Object.entries(keep).filter((entry): entry is [string, string] =>
    Boolean(entry[1]),
  );
  const standard = (f: FilterChoice) => f.standard ?? "";
  const given: Record<string, string> = Object.fromEntries([
    ...(search ? [[searchName, search.value ?? ""]] : []),
    ...filters.map((f) => [f.name, f.value ?? standard(f)]),
  ]);

  function address(values: Readonly<Record<string, string>>) {
    const params = new URLSearchParams(kept);
    const text = search ? values[searchName].trim() : "";
    if (text) params.set(searchName, text);
    for (const f of filters)
      if (values[f.name] !== standard(f)) params.set(f.name, values[f.name]);
    const query = params.toString();
    return query ? `${action}?${query}` : action;
  }

  const [now, setNow] = useState(given);
  const [waiting, setWaiting] = useState(false);
  const [pending, startTransition] = useTransition();
  // The address changed: by this form, or by a link, a saved view or Back.
  // What is being typed is kept; else the fields follow the address.
  const there = address(given);
  const [seen, setSeen] = useState(there);
  if (!waiting && !pending && there !== seen) {
    setSeen(there);
    if (address(now) !== there) setNow(given);
  }

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    function outside(event: PointerEvent) {
      const at = event.target;
      if (box.current?.open && at instanceof Node && !box.current.contains(at))
        box.current.open = false;
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);

  function go(values: Readonly<Record<string, string>>) {
    clearTimeout(timer.current);
    setWaiting(false);
    startTransition(() => router.replace(address(values), { scroll: false }));
  }

  function change(name: string, value: string) {
    const next = { ...now, [name]: value };
    setNow(next);
    setWaiting(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => go(next), WAIT);
  }

  function onEscape(event: KeyboardEvent<HTMLDetailsElement>) {
    if (event.key !== "Escape" || !event.currentTarget.open) return;
    event.stopPropagation();
    event.currentTarget.open = false;
    event.currentTarget.querySelector("summary")?.focus();
  }

  /** The panel lies over the list, so it closes when the focus moves on. */
  function onLeave(event: FocusEvent<HTMLDetailsElement>) {
    const to = event.relatedTarget;
    if (to && !event.currentTarget.contains(to))
      event.currentTarget.open = false;
  }

  const empty = Object.fromEntries([
    ...(search ? [[searchName, ""]] : []),
    ...filters.map((f) => [f.name, standard(f)]),
  ]);
  const set = filters.filter((f) => now[f.name] !== standard(f)).length;
  const any = address(now) !== address(empty);
  const fields = filters.map((f) => (
    <div
      key={f.name}
      className={cn(
        "flex max-w-full min-w-0",
        filters.length > 1 ? "flex-col gap-1" : "items-center gap-2",
      )}
    >
      <label
        htmlFor={`${id}-${f.name}`}
        className="shrink-0 text-[13px] font-medium"
      >
        {f.label}
      </label>
      <select
        id={`${id}-${f.name}`}
        name={f.name}
        value={now[f.name]}
        onChange={(event) => change(f.name, event.target.value)}
        className={cn(INPUT, "min-w-0", filters.length > 1 && "w-full")}
      >
        {f.all === undefined ? null : <option value="">{f.all}</option>}
        {f.options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  ));

  return (
    <div
      className="flex max-w-full min-w-0 flex-wrap items-center gap-2.5"
      data-filter-bar=""
    >
      <form
        method="get"
        action={action}
        aria-label={label}
        onSubmit={(event) => {
          event.preventDefault();
          go(now);
        }}
        className="relative flex max-w-full min-w-0 flex-1 basis-80 flex-wrap items-center gap-2.5"
      >
        {kept.map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        {search ? (
          <input
            type="search"
            name={searchName}
            aria-label={search.label}
            placeholder={search.label}
            value={now[searchName]}
            onChange={(event) => change(searchName, event.target.value)}
            className={cn(INPUT, "w-full min-w-0 sm:w-84")}
          />
        ) : null}
        {filters.length > 1 ? (
          <details ref={box} onKeyDown={onEscape} onBlur={onLeave}>
            <summary
              className={cn(
                buttonVariants({ variant: "outline" }),
                "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
              )}
            >
              {set > 0 ? `Filters (${set})` : "Filters"}
              <ChevronDown aria-hidden="true" />
            </summary>
            <div className="bg-popover absolute top-full left-0 z-30 mt-2 grid w-full max-w-xl grid-cols-1 gap-3 rounded-xl border p-4 shadow-lg sm:grid-cols-2">
              {fields}
            </div>
          </details>
        ) : (
          fields
        )}
        <noscript>
          <Button type="submit" variant="outline">
            Apply filters
          </Button>
        </noscript>
        {any ? (
          <Link
            href={address(empty)}
            scroll={false}
            onClick={(event) => {
              // The link goes away with the filters: the focus stays here.
              event.currentTarget
                .closest("form")
                ?.querySelector<HTMLElement>(
                  "input[type=search], summary, select",
                )
                ?.focus();
              clearTimeout(timer.current);
              setWaiting(false);
              setNow(empty);
            }}
            className="text-link rounded text-sm underline underline-offset-4"
          >
            Clear filters
          </Link>
        ) : null}
        <p role="status" className="text-muted-foreground text-sm">
          {waiting || pending ? (
            <span className={found ? undefined : "sr-only"}>Updating…</span>
          ) : (
            found
          )}
        </p>
      </form>
      {children ? (
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      ) : null}
    </div>
  );
}
