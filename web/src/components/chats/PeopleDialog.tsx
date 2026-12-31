"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Check, Search, X } from "lucide-react";
import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { PersonMark } from "./ChatIcon";
import {
  addToChat,
  ChatsError,
  loadColleagues,
  startDirectChat,
  startGroupChat,
} from "./data";
import {
  type Colleague,
  findColleagues,
  GROUP_NAME_MAX,
  groupProblem,
} from "./model";

/** As many as are drawn at once; the search finds the others. */
const SHOWN = 100;

/** What the window is opened for. */
export type PeopleTask =
  /** One person is a chat of two, more are a group with a name. */
  | { kind: "new" }
  /** A group from the start ("Make a group" in a chat of two), with who was in it. */
  | { kind: "group"; people: readonly string[] }
  | {
      kind: "add";
      chatId: string;
      name: string;
      /** Who is in it already: not offered again. */
      inside: readonly string[];
    };

/**
 * New chat, Make a group and Add people: one window in the middle, with a
 * search over everybody in the company (name, role, department).
 */
export function PeopleDialog({
  task,
  meId,
  onClose,
  onDone,
  opener,
}: {
  task: PeopleTask | null;
  meId: string;
  onClose: () => void;
  /** The chat to open: the new one, the one there was, or the group with more people in it. */
  onDone: (chatId: string) => void;
  opener?: RefObject<HTMLElement | null>;
}) {
  const search = useRef<HTMLInputElement | null>(null);
  return (
    <Dialog.Root
      open={task !== null}
      modal="trap-focus"
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          initialFocus={search}
          finalFocus={opener}
          data-people-window=""
          className="bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex h-[90vh] flex-col overflow-hidden rounded-t-2xl border shadow-2xl transition-[opacity,translate] outline-none data-ending-style:opacity-0 data-starting-style:opacity-0 sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:h-[min(620px,calc(100vh-2rem))] sm:w-[460px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
        >
          {task ? (
            <PickPeople
              task={task}
              meId={meId}
              search={search}
              onDone={onDone}
            />
          ) : null}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const TITLE = {
  new: "New chat",
  group: "New group",
  add: "Add people",
} as const;

function PickPeople({
  task,
  meId,
  search,
  onDone,
}: {
  task: PeopleTask;
  meId: string;
  search: RefObject<HTMLInputElement | null>;
  onDone: (chatId: string) => void;
}) {
  const id = useId();
  const [everybody, setEverybody] = useState<Colleague[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<readonly string[]>(
    task.kind === "group" ? task.people : [],
  );
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const nameField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    loadColleagues(meId)
      .then((people) => {
        if (live) setEverybody(people);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [meId, asked]);

  const offered = useMemo(() => {
    const inside = new Set(task.kind === "add" ? task.inside : []);
    return (everybody ?? []).filter((p) => !inside.has(p.id));
  }, [everybody, task]);
  const found = useMemo(() => findColleagues(offered, query), [offered, query]);
  const nameOf = (person: string) =>
    everybody?.find((p) => p.id === person)?.name ?? "Somebody";
  const isGroup =
    task.kind === "group" || (task.kind === "new" && chosen.length > 1);

  function toggle(person: string) {
    setError(null);
    setChosen((now) =>
      now.includes(person) ? now.filter((p) => p !== person) : [...now, person],
    );
  }

  /** Arrow keys walk from the search through the list and back. */
  function walk(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const rows = [
      ...(list.current?.querySelectorAll<HTMLElement>("button") ?? []),
    ];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = at + (event.key === "ArrowDown" ? 1 : -1);
    event.preventDefault();
    if (next < 0) search.current?.focus();
    else rows[Math.min(next, rows.length - 1)]?.focus();
  }

  async function submit() {
    if (busy) return;
    const problem = isGroup
      ? groupProblem(name, chosen.length)
      : chosen.length === 0
        ? "Pick somebody first."
        : null;
    if (problem) {
      setError(problem);
      (isGroup && chosen.length > 0
        ? nameField.current
        : search.current
      )?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (task.kind === "add") {
        await addToChat(task.chatId, chosen);
        onDone(task.chatId);
      } else if (isGroup) onDone(await startGroupChat(name, chosen));
      else onDone(await startDirectChat(chosen[0]));
    } catch (e) {
      setError(
        e instanceof ChatsError ? e.message : "That did not work. Try again.",
      );
      setBusy(false);
    }
  }

  let results: ReactNode;
  if (failed)
    results = (
      <div role="alert" className="space-y-2 px-4 py-6 text-center text-sm">
        <p>Your colleagues could not be loaded.</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setFailed(false);
            setAsked((n) => n + 1);
          }}
        >
          Try again
        </Button>
      </div>
    );
  else if (!everybody)
    results = (
      <p role="status" className="text-muted-foreground px-4 py-6 text-sm">
        Loading your colleagues…
      </p>
    );
  else if (found.length === 0)
    results = (
      <p
        role="status"
        className="text-muted-foreground px-4 py-6 text-center text-sm"
      >
        {query.trim()
          ? "Nobody matches your search."
          : "Everybody is in this group already."}
      </p>
    );
  else
    results = (
      <>
        <ul ref={list} aria-label="Colleagues" className="p-2">
          {found.slice(0, SHOWN).map((p) => {
            const on = chosen.includes(p.id);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(p.id)}
                  className={cn(
                    "hover:bg-accent flex min-h-11 w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-inset",
                    on && "bg-selected hover:bg-selected",
                  )}
                >
                  <PersonMark name={p.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {p.name}
                      <span className="sr-only">, </span>
                    </span>
                    <span className="text-muted-foreground block truncate text-xs">
                      {p.about}
                    </span>
                  </span>
                  {on ? (
                    <Check
                      aria-hidden="true"
                      className="text-link size-4 shrink-0"
                    />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
        {found.length > SHOWN ? (
          <p className="text-muted-foreground px-4 pb-3 text-xs">
            The first {SHOWN} of {found.length}. Type a name to find the others.
          </p>
        ) : null}
      </>
    );

  return (
    <form
      className="flex h-full min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="flex items-center gap-2 border-b px-4 py-2">
        <Dialog.Title className="min-w-0 flex-1 truncate text-sm font-semibold">
          {TITLE[task.kind]}
          {task.kind === "add" ? ` to ${task.name}` : ""}
        </Dialog.Title>
        <Dialog.Close className="hover:bg-accent flex size-9 items-center justify-center rounded-lg">
          <X aria-hidden="true" className="size-4" />
          <span className="sr-only">Close</span>
        </Dialog.Close>
      </div>
      <div className="space-y-2 border-b px-4 py-3">
        {task.kind === "add" ? (
          <p className="text-sm">
            Whoever you add can read everything that was written in this group
            before.
          </p>
        ) : null}
        <label className="relative block">
          <span className="sr-only">Search people</span>
          <Search
            aria-hidden="true"
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2"
          />
          <input
            ref={search}
            type="search"
            value={query}
            autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && query.trim()) {
                // Takes the first one, so a few names are quickly typed.
                event.preventDefault();
                if (found[0]) {
                  if (!chosen.includes(found[0].id)) toggle(found[0].id);
                  setQuery("");
                }
              } else if (event.key === "Escape" && query) {
                event.preventDefault();
                event.stopPropagation();
                setQuery("");
              } else walk(event);
            }}
            placeholder="Name, role or department"
            className="border-input bg-background focus-visible:ring-ring/50 h-[38px] w-full rounded-full border pr-4 pl-9.5 text-sm outline-none focus-visible:ring-3"
          />
        </label>
        {chosen.length > 0 ? (
          <ul aria-label="Chosen" className="flex flex-wrap gap-1.5">
            {chosen.map((p) => (
              <li
                key={p}
                className="bg-selected text-link flex max-w-full items-center gap-1 rounded-full py-0.5 pr-1 pl-2.5 text-xs font-medium"
              >
                <span className="truncate">{nameOf(p)}</span>
                <button
                  type="button"
                  onClick={() => {
                    toggle(p);
                    search.current?.focus();
                  }}
                  className="hover:bg-accent flex size-6 shrink-0 items-center justify-center rounded-full"
                >
                  <X aria-hidden="true" className="size-3" />
                  <span className="sr-only">Take {nameOf(p)} out</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        onKeyDown={walk}
      >
        {results}
      </div>
      <div className="space-y-2.5 border-t px-4 py-3">
        {isGroup ? (
          <label className="block space-y-1">
            <span className="text-xs font-medium">Group name</span>
            <input
              ref={nameField}
              value={name}
              required
              maxLength={GROUP_NAME_MAX}
              autoComplete="off"
              aria-describedby={`${id}-about`}
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
              className="border-input bg-background focus-visible:ring-ring/50 h-9 w-full rounded-lg border px-3 text-sm outline-none focus-visible:ring-3"
            />
          </label>
        ) : null}
        {task.kind !== "add" ? (
          <p id={`${id}-about`} className="text-muted-foreground text-xs">
            {isGroup
              ? "Only the people in the group can read it. Whoever is added later reads what was written before."
              : "Pick one person for a chat of two, or more for a group with a name."}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-status-critical text-xs font-medium">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Dialog.Close
            render={<Button type="button" variant="outline" />}
            disabled={busy}
          >
            Cancel
          </Dialog.Close>
          <Button type="submit" disabled={busy}>
            {busy
              ? "One moment…"
              : task.kind === "add"
                ? "Add to group"
                : isGroup
                  ? "Make group"
                  : "Start chat"}
          </Button>
        </div>
      </div>
    </form>
  );
}
