"use client";

import { Popover } from "@base-ui/react/popover";
import { Bookmark, Check } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useId, useRef, useState } from "react";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { useThreadsOptional } from "@/components/threads/PopoverProvider";
import { Button, buttonVariants } from "@/components/ui/button";
import { isTop } from "@/lib/top";
import { cn } from "@/lib/utils";
import {
  addView,
  loadViews,
  renameView,
  shareView,
  takeAwayView,
  ViewsError,
} from "./data";
import {
  filtersOf,
  NAME_MAX,
  sameFilters,
  type SavedView,
  viewHref,
  type ViewPage,
} from "./model";

const SMALL = "text-link rounded text-xs underline underline-offset-4";

/**
 * "Saved views" on a page with filters (docs/09 §3): keep the filters of now
 * under a name, open, rename, share with the department, take away. Nothing is
 * read until it is opened, so it costs the page nothing.
 */
export function SavedViews({ page }: { page: ViewPage }) {
  const viewer = useThreadsOptional()?.viewer;
  const [open, setOpen] = useState(false);
  const [views, setViews] = useState<SavedView[] | null>(null);
  const [now, setNow] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState("");
  const [shared, setShared] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [leaving, setLeaving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    bad: boolean;
  } | null>(null);
  const nameId = useId();
  const popup = useRef<HTMLDivElement>(null);
  if (!viewer) return null;
  const mayShare = viewer.role === "team_lead" || isTop(viewer.role);

  async function read() {
    if (!viewer) return;
    setFailed(false);
    try {
      setViews(await loadViews(page, viewer.personId));
    } catch {
      setFailed(true);
    }
  }

  /** One change at a time; what was typed stays when it did not work. */
  async function act(work: () => Promise<void>, done: string) {
    if (busy) return false;
    setBusy(true);
    setMessage(null);
    try {
      await work();
      await read();
      setMessage({ text: done, bad: false });
      // The button that was pressed may be gone: the focus stays in the window.
      popup.current?.focus();
      return true;
    } catch (error) {
      setMessage({
        text:
          error instanceof ViewsError
            ? error.message
            : "That did not work. Nothing was changed.",
        bad: true,
      });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const typed = name.trim();
    if (!viewer) return;
    if (typed === "") {
      setMessage({ text: "Give the view a name.", bad: true });
      return;
    }
    const ok = await act(
      () =>
        addView({
          page,
          meId: viewer.personId,
          name: typed,
          filters: now,
          shared: mayShare && shared,
        }),
      `Saved as ${typed}.`,
    );
    if (ok) {
      setName("");
      setShared(false);
    }
  }

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) return;
        setMessage(null);
        setEditing(null);
        setLeaving(null);
        setNow(filtersOf(page, new URLSearchParams(window.location.search)));
        void read();
      }}
    >
      <Popover.Trigger
        className={buttonVariants({ variant: "outline" })}
        data-saved-views={page}
      >
        <Bookmark aria-hidden="true" />
        Saved views
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          sideOffset={6}
          align="end"
          className="z-40 outline-none"
        >
          <Popover.Popup
            ref={popup}
            className="bg-popover text-popover-foreground flex max-h-[min(32rem,80dvh)] w-[min(22rem,calc(100vw-2rem))] flex-col rounded-xl border shadow-lg outline-none"
          >
            <Popover.Title className="border-b px-3 py-2.5 text-sm font-semibold">
              Saved views
            </Popover.Title>
            <div className="min-h-0 overflow-y-auto px-3 py-2">
              {failed ? (
                <p role="alert" className="py-1 text-sm">
                  The saved views could not be loaded.{" "}
                  <button
                    type="button"
                    className={SMALL}
                    onClick={() => void read()}
                  >
                    Try again
                  </button>
                </p>
              ) : views === null ? (
                <p role="status" className="text-muted-foreground py-1 text-sm">
                  Loading…
                </p>
              ) : views.length === 0 ? (
                <p className="text-muted-foreground py-1 text-sm">
                  None yet. Set the filters you use often, then save them here
                  under a name.
                </p>
              ) : (
                <ul className="divide-y" aria-label="Saved views">
                  {views.map((view) => (
                    <li key={view.id} data-view={view.id} className="py-1.5">
                      {editing?.id === view.id ? (
                        <form
                          className="flex flex-wrap items-center gap-2"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const typed = editing.name.trim();
                            if (typed === "" || typed === view.name) {
                              setEditing(null);
                              return;
                            }
                            void act(
                              () => renameView(view, typed),
                              `Renamed to ${typed}.`,
                            ).then((ok) => {
                              if (ok) setEditing(null);
                            });
                          }}
                        >
                          <input
                            aria-label={`New name for ${view.name}`}
                            value={editing.name}
                            maxLength={NAME_MAX}
                            autoFocus
                            onChange={(event) =>
                              setEditing({
                                id: view.id,
                                name: event.target.value,
                              })
                            }
                            className={cn(INPUT, "min-w-0 flex-1 py-1.5")}
                          />
                          <Button type="submit" size="sm" disabled={busy}>
                            Rename
                          </Button>
                          <button
                            type="button"
                            className={SMALL}
                            onClick={() => setEditing(null)}
                          >
                            Keep the name
                          </button>
                        </form>
                      ) : (
                        <>
                          <Link
                            href={viewHref(page, view.filters)}
                            onClick={() => setOpen(false)}
                            className="hover:bg-accent flex min-h-8 items-center gap-2 rounded-md px-1 text-sm font-medium"
                          >
                            <span className="min-w-0 flex-1 break-words">
                              {view.name}
                            </span>
                            {sameFilters(view.filters, now) ? (
                              <>
                                <Check
                                  aria-hidden="true"
                                  className="size-4 shrink-0"
                                />
                                <span className="sr-only">(on now)</span>
                              </>
                            ) : null}
                          </Link>
                          <div className="text-muted-foreground flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs">
                            {view.shared ? (
                              <span>
                                {view.mine
                                  ? "Shared with your department"
                                  : "Shared by a colleague"}
                              </span>
                            ) : null}
                            {view.mine ? (
                              leaving === view.id ? (
                                <>
                                  <span>Take it away?</span>
                                  <button
                                    type="button"
                                    className={SMALL}
                                    disabled={busy}
                                    onClick={() =>
                                      void act(
                                        () => takeAwayView(view),
                                        `${view.name} was taken away.`,
                                      )
                                    }
                                  >
                                    Yes, take away
                                  </button>
                                  <button
                                    type="button"
                                    className={SMALL}
                                    onClick={() => setLeaving(null)}
                                  >
                                    No
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className={SMALL}
                                    aria-label={`Rename ${view.name}`}
                                    onClick={() =>
                                      setEditing({
                                        id: view.id,
                                        name: view.name,
                                      })
                                    }
                                  >
                                    Rename
                                  </button>
                                  {mayShare ? (
                                    <button
                                      type="button"
                                      className={SMALL}
                                      disabled={busy}
                                      aria-label={
                                        view.shared
                                          ? `Stop sharing ${view.name}`
                                          : `Share ${view.name}`
                                      }
                                      onClick={() =>
                                        void act(
                                          () => shareView(view, !view.shared),
                                          view.shared
                                            ? `${view.name} is only yours now.`
                                            : `${view.name} is shared with your department.`,
                                        )
                                      }
                                    >
                                      {view.shared ? "Stop sharing" : "Share"}
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    className={SMALL}
                                    aria-label={`Take away ${view.name}`}
                                    onClick={() => setLeaving(view.id)}
                                  >
                                    Take away
                                  </button>
                                </>
                              )
                            ) : null}
                          </div>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <form
              aria-label="Save this view"
              onSubmit={(event) => void save(event)}
              className="flex flex-col gap-2 border-t px-3 py-3"
            >
              <label htmlFor={nameId} className="text-xs font-medium">
                Save this view as
              </label>
              <div className="flex items-center gap-2">
                <input
                  id={nameId}
                  value={name}
                  maxLength={NAME_MAX}
                  autoComplete="off"
                  onChange={(event) => setName(event.target.value)}
                  className={cn(INPUT, "min-w-0 flex-1 py-1.5")}
                />
                <Button type="submit" size="sm" disabled={busy}>
                  Save
                </Button>
              </div>
              {mayShare ? (
                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={shared}
                    onChange={(event) => setShared(event.target.checked)}
                    className="size-4"
                  />
                  Share with my department
                </label>
              ) : null}
              <p
                role="status"
                className={cn(
                  "text-xs empty:hidden",
                  message?.bad
                    ? "text-status-critical"
                    : "text-muted-foreground",
                )}
              >
                {message?.text}
              </p>
            </form>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
