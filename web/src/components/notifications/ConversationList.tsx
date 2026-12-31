"use client";

import { BellOff, Search } from "lucide-react";
import type { RefObject } from "react";
import { ChatIcon } from "@/components/chats/ChatIcon";
import { chatAbout, chatPreview } from "@/components/chats/model";
import { StatusChip } from "@/components/data/StatusChip";
import { RecordIcon } from "@/components/threads/Conversation";
import { clip, placeOf } from "@/components/threads/model";
import { formatDate, formatTime, istDateKey } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  INBOX_FILTERS,
  type InboxFilter,
  type InboxRow,
  isPersonChat,
  type ListRow,
} from "./inbox-model";

function shortTime(iso: string, now: Date = new Date()): string {
  return istDateKey(iso) === istDateKey(now)
    ? formatTime(iso)
    : formatDate(iso, { now });
}

function remarkPreview(
  row: InboxRow,
  names: ReadonlyMap<string, string>,
): string {
  if (!row.latest) return "No messages yet";
  const author = names.get(row.latest.author_id);
  return `${author ? `${author.split(" ")[0]}: ` : ""}${clip(row.latest.body, 90)}`;
}

/**
 * The conversation list (docs/03 §4, docs/09 §1 conversation row): one row
 * per record, the record icon, name, time of the last message, "Name: last
 * message", the unread count, a status chip and where the record lives. A
 * chat between people has the person or the group instead of a record. The
 * open row has the accent tint, a bar on its left edge and aria-current.
 */
export function ConversationList({
  rows,
  counts,
  filter,
  onFilter,
  query,
  onQuery,
  searchRef,
  openId,
  cursorId,
  onOpen,
  names,
  meId,
  unsent,
  searching,
}: {
  rows: readonly ListRow[];
  counts: Record<InboxFilter, number>;
  filter: InboxFilter;
  onFilter: (filter: InboxFilter) => void;
  query: string;
  onQuery: (query: string) => void;
  searchRef: RefObject<HTMLInputElement | null>;
  openId: string | null;
  cursorId: string | null;
  onOpen: (row: ListRow) => void;
  names: ReadonlyMap<string, string>;
  meId: string;
  /** Chats with a message that did not arrive. */
  unsent: ReadonlySet<string>;
  searching: boolean;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2 border-b px-3 pt-2.5 pb-2.5">
        <label className="relative block">
          <span className="sr-only">Search chats and messages</span>
          <Search
            aria-hidden="true"
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2"
          />
          <input
            ref={searchRef}
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && query) {
                e.preventDefault();
                onQuery("");
              }
            }}
            placeholder="Search chats and messages"
            className="border-input bg-background focus-visible:ring-ring/50 h-[38px] w-full rounded-full border pr-4 pl-9.5 text-sm outline-none focus-visible:ring-3"
          />
        </label>
        <div
          role="group"
          aria-label="Filter conversations"
          className="flex flex-wrap gap-1.5"
        >
          {INBOX_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              aria-pressed={filter === f.id}
              onClick={() => onFilter(f.id)}
              className={cn(
                "border-input h-8 rounded-full border px-3 text-[13px] font-medium pointer-coarse:min-h-10",
                filter === f.id
                  ? "border-primary bg-selected text-link"
                  : "hover:bg-accent",
              )}
            >
              {f.label}{" "}
              <span
                className={cn(
                  "tabular-nums",
                  filter !== f.id && "text-tertiary",
                )}
              >
                {counts[f.id]}
              </span>
            </button>
          ))}
        </div>
        {searching ? (
          <p className="text-muted-foreground text-xs" role="status">
            Searching messages…
          </p>
        ) : null}
      </div>
      {rows.length === 0 ? (
        <p
          className="text-muted-foreground px-4 py-8 text-center text-sm"
          role="status"
        >
          {query
            ? "No conversations match your search."
            : "No conversations here."}
        </p>
      ) : (
        <ul
          aria-label="Conversations"
          className="min-h-0 flex-1 overflow-y-auto"
        >
          {rows.map((row) => {
            const person = isPersonChat(row);
            const preview = person
              ? chatPreview(row.chat, meId)
              : remarkPreview(row, names);
            const open = openId === row.id;
            return (
              <li key={row.id}>
                <button
                  type="button"
                  data-conversation-row={row.id}
                  data-cursor={cursorId === row.id ? "" : undefined}
                  aria-current={open ? "true" : undefined}
                  onClick={() => onOpen(row)}
                  className={cn(
                    "hover:bg-background relative flex w-full items-start gap-3 border-b px-3.5 py-[11px] text-left outline-none focus-visible:ring-3 focus-visible:ring-inset",
                    open &&
                      "bg-selected before:bg-primary hover:bg-selected before:absolute before:inset-y-0 before:left-0 before:w-[3px]",
                    cursorId === row.id && !open && "bg-muted/60",
                  )}
                >
                  {person ? (
                    <ChatIcon chat={row.chat} className="mt-0.5" />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="bg-selected text-link mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg"
                    >
                      <RecordIcon
                        recordType={row.key.recordType}
                        className="size-4"
                      />
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span
                        className={cn(
                          "min-w-0 flex-1 truncate text-sm",
                          row.unread > 0 ? "font-semibold" : "font-medium",
                          open && "text-link",
                        )}
                      >
                        {row.label}
                        {/* The name is the row's text: the unread count is read right after the record. */}
                        <span className="sr-only">
                          {row.unread > 0 ? `, ${row.unread} unread` : ""}.{" "}
                        </span>
                      </span>
                      <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                        {shortTime(row.lastAt)}
                        <span className="sr-only">. </span>
                      </span>
                      {row.unread > 0 ? (
                        <span
                          aria-hidden="true"
                          data-unread={row.unread}
                          className="bg-primary text-primary-foreground min-w-5 shrink-0 rounded-full px-1.5 text-center text-[11px] leading-5 font-semibold tabular-nums"
                        >
                          {row.unread}
                        </span>
                      ) : null}
                    </span>
                    <span
                      data-preview=""
                      className="text-muted-foreground mt-0.5 block truncate text-xs"
                    >
                      {preview}
                    </span>
                    {person ? (
                      <span className="text-muted-foreground mt-1 flex items-center gap-1.5 text-xs">
                        {row.chat.muted ? (
                          <>
                            <BellOff
                              aria-hidden="true"
                              className="size-3.5 shrink-0"
                            />
                            <span className="sr-only">Muted. </span>
                          </>
                        ) : null}
                        {unsent.has(row.chat.id) ? (
                          <span className="text-destructive shrink-0 font-medium">
                            Not sent
                          </span>
                        ) : null}
                        <span className="truncate">{chatAbout(row.chat)}</span>
                      </span>
                    ) : (
                      <span className="mt-1 flex items-center gap-2 text-xs">
                        <StatusChip
                          enumName="thread_status"
                          value={row.status}
                        />
                        {row.overdue ? (
                          <span className="text-destructive font-medium">
                            Overdue
                          </span>
                        ) : null}
                        <span className="text-muted-foreground truncate">
                          {placeOf(row.key, row.label)}
                        </span>
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
