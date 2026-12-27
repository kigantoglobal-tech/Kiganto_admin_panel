"use client";

import { MessageSquare, X } from "lucide-react";
import { type ElementType, useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { StatusChip } from "@/components/data/StatusChip";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { RecordIcon } from "./Conversation";
import {
  fetchBadges,
  LIST_LIMIT,
  type ListData,
  loadRemarksList,
  unreadRemarkCount,
} from "./data";
import {
  type BadgeCounts,
  clip,
  conversationStatus,
  groupConversations,
  keyId,
  LIST_FILTERS,
  type ListFilter,
  passesFilter,
  placeOf,
} from "./model";
import { useThreads } from "./PopoverProvider";

/**
 * The Remarks list (docs/03 §2, docs/09 §5, N20): every conversation the
 * person can read (RLS decides, nothing is filtered in the browser beyond the
 * chips), newest first, with filters All, Waiting for me, I raised, KPIs and
 * Open. A row opens its chat in the same window with a back arrow.
 */
export function RemarksList({
  onOpen,
  onClose,
  TitleAs = "h2",
}: {
  onOpen: (threadId: string) => void;
  onClose: () => void;
  TitleAs?: ElementType;
}) {
  const { viewer, version } = useThreads();
  const [data, setData] = useState<ListData | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<ListFilter>("all");
  const [counts, setCounts] = useState<Map<string, BadgeCounts>>(new Map());

  useEffect(() => {
    let live = true;
    loadRemarksList(viewer.personId)
      .then(async (result) => {
        if (!live) return;
        setData(result);
        const keys = groupConversations(result.threads).map((c) => c.key);
        try {
          const badges = await fetchBadges(keys.slice(0, 500));
          if (live) setCounts(badges);
        } catch {
          // Rows still show; unread counts are left out rather than guessed.
        }
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [viewer.personId, version]);

  const conversations = useMemo(() => {
    const all = groupConversations(data?.threads ?? []);
    // Unread first, then newest (docs/09 §2 Remarks list).
    return all.sort((a, b) => {
      const ua = counts.get(keyId(a.key))?.unread ?? 0;
      const ub = counts.get(keyId(b.key))?.unread ?? 0;
      if (ua > 0 !== ub > 0) return ua > 0 ? -1 : 1;
      return b.lastAt.localeCompare(a.lastAt);
    });
  }, [data, counts]);

  const raised = data?.raised ?? new Set<string>();
  const shown = conversations.filter((c) =>
    passesFilter(c, filter, viewer.personId, raised),
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex items-center gap-2 border-b px-3 py-2">
        <TitleAs className="flex-1 text-sm font-semibold">Remarks</TitleAs>
        <button
          type="button"
          onClick={onClose}
          className="hover:bg-accent flex size-9 items-center justify-center rounded-lg"
        >
          <X aria-hidden="true" className="size-4" />
          <span className="sr-only">Close</span>
        </button>
      </header>
      <div
        role="group"
        aria-label="Filter remarks"
        className="flex flex-wrap gap-1.5 border-b px-3 py-2"
      >
        {LIST_FILTERS.map((f) => {
          const n = conversations.filter((c) =>
            passesFilter(c, f.id, viewer.personId, raised),
          ).length;
          return (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium",
                filter === f.id
                  ? "bg-selected text-link border-transparent"
                  : "border-[var(--hl2)]",
              )}
            >
              {f.label}
              <span
                className={cn(
                  "tabular-nums",
                  filter === f.id ? "text-link" : "text-tertiary",
                )}
              >
                {data ? n : ""}
              </span>
            </button>
          );
        })}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {failed ? (
          <div className="p-4">
            <ErrorState
              title="Your remarks could not be loaded"
              description="Nothing was changed. Try again in a moment."
            />
          </div>
        ) : data === null ? (
          <ul className="space-y-2 p-3" aria-hidden="true">
            {[0, 1, 2, 3].map((i) => (
              <li
                key={i}
                className="h-14 animate-pulse rounded-lg bg-[var(--s3)]"
              />
            ))}
          </ul>
        ) : shown.length === 0 ? (
          <div className="p-4">
            <EmptyState
              title={filter === "all" ? "No remarks yet" : "Nothing here"}
              icon={MessageSquare}
              headingLevel={3}
            >
              {filter === "all"
                ? "Remarks on records you can open will show here. Start one from a record's speech-bubble button."
                : "No conversation matches this filter."}
            </EmptyState>
          </div>
        ) : (
          <ul aria-label="Conversations" data-testid="remarks-list">
            {shown.map((c) => {
              const newest = [...c.threads].sort((a, b) =>
                (b.last_message_at ?? b.created_at).localeCompare(
                  a.last_message_at ?? a.created_at,
                ),
              )[0];
              const last = data.latest.get(newest.id);
              const author = last
                ? last.author_id === viewer.personId
                  ? "You"
                  : (data.people.get(last.author_id)?.name ?? "Someone")
                : null;
              const unread = counts.get(keyId(c.key))?.unread ?? 0;
              return (
                <li key={keyId(c.key)} data-conversation-row={c.label}>
                  <button
                    type="button"
                    onClick={() => onOpen(newest.id)}
                    className="hover:bg-accent flex w-full gap-3 border-b px-3 py-2.5 text-left"
                  >
                    <span className="bg-selected text-link mt-0.5 flex size-[30px] shrink-0 items-center justify-center rounded-lg">
                      <RecordIcon
                        recordType={c.key.recordType}
                        className="size-4"
                      />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-baseline gap-2">
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate text-sm",
                            unread > 0 ? "font-bold" : "font-semibold",
                          )}
                        >
                          {c.label}
                        </span>
                        <span className="text-tertiary shrink-0 text-xs">
                          {formatRelative(c.lastAt)}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate text-[13px]",
                            unread > 0
                              ? "text-foreground"
                              : "text-muted-foreground",
                          )}
                        >
                          {last
                            ? `${author}: ${clip(last.removed_at ? "Message removed" : last.body, 90)}`
                            : "No messages yet"}
                        </span>
                        {unread > 0 ? (
                          <span className="bg-primary text-primary-foreground rounded-full px-1.5 text-[11px] font-semibold tabular-nums">
                            {unread}
                            <span className="sr-only"> unread</span>
                          </span>
                        ) : null}
                      </span>
                      <span className="flex min-w-0 items-center gap-2">
                        <StatusChip
                          enumName="thread_status"
                          value={conversationStatus(c)}
                        />
                        <span className="text-tertiary min-w-0 truncate text-[11.5px]">
                          {placeOf(c.key, c.label)}
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {data?.cut ? <CutNote /> : null}
      </div>
    </div>
  );
}

/** The list ends at LIST_LIMIT remarks: it says so, whatever the filter shows (G-10). */
export function CutNote() {
  return (
    <p className="text-muted-foreground px-3 py-2 text-xs">
      Only the {LIST_LIMIT} remarks with the newest activity are looked at here.
      Older ones are on their record.
    </p>
  );
}

/**
 * The speech-bubble button next to the bell (docs/03 §2 Remarks list): how
 * many remarks have something unread for the person, and the list on click.
 */
export function RemarksButton() {
  const { openList, version } = useThreads();
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    const load = () =>
      void unreadRemarkCount().then((n) => live && setCount(n));
    load();
    const interval = setInterval(load, 60_000);
    return () => {
      live = false;
      clearInterval(interval);
    };
  }, [version]);

  const unread = count ?? 0;
  return (
    <button
      type="button"
      onClick={(e) => openList(e.currentTarget)}
      aria-label={unread > 0 ? `Remarks, ${unread} unread` : "Remarks"}
      className="hover:bg-accent hover:text-accent-foreground relative flex size-9 shrink-0 items-center justify-center rounded-lg"
    >
      <MessageSquare aria-hidden="true" className="size-4" />
      {unread > 0 ? (
        <span
          aria-hidden="true"
          className="bg-primary text-primary-foreground absolute -top-0.5 -right-0.5 min-w-4 rounded-full px-1 text-[10px] leading-4 font-semibold tabular-nums"
        >
          {unread > 99 ? "99+" : unread}
        </span>
      ) : null}
    </button>
  );
}
