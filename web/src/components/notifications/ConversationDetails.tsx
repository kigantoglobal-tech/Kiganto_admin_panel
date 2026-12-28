"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { StatusChip } from "@/components/data/StatusChip";
import { RecordIcon } from "@/components/threads/Conversation";
import type { ChatTarget } from "@/components/threads/PopoverProvider";
import { clip, initials, isOverdue } from "@/components/threads/model";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { enumLabel } from "@/lib/enums";
import { cn } from "@/lib/utils";
import { type ConversationPerson, peopleOfThreads } from "./data";
import type { InboxRow } from "./inbox-model";

const ROLE_WORD: Record<string, string> = {
  raiser: "raised",
  assignee: "assigned",
  mentioned: "mentioned",
  watcher: "watching",
};

/**
 * The details panel (docs/03 §4, 290 px on screens 1200 px and wider): the
 * record and Go to, each remark on it (status, type, who to whom, reply-by
 * and its latest line), and the people in the conversation. Clicking a remark
 * makes it the one the composer replies to.
 */
export function ConversationDetails({
  row,
  chat,
  focusThreadId,
  onFocusThread,
  names,
}: {
  row: InboxRow;
  chat: ChatTarget | null;
  focusThreadId: string | null;
  onFocusThread: (threadId: string) => void;
  names: ReadonlyMap<string, string>;
}) {
  const [people, setPeople] = useState<ConversationPerson[] | null>(null);
  const [raisers, setRaisers] = useState<Map<string, string>>(new Map());
  const [failed, setFailed] = useState(false);
  const ids = row.conversation.threads.map((t) => t.id).join(",");

  useEffect(() => {
    let live = true;
    peopleOfThreads(ids ? ids.split(",") : [])
      .then((result) => {
        if (!live) return;
        setPeople(result.people);
        setRaisers(result.raisers);
        setFailed(false);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [ids]);

  const nameOf = (id: string | null | undefined) =>
    (id && (people?.find((p) => p.id === id)?.name ?? names.get(id))) || null;

  return (
    <aside
      aria-label="Details"
      className="flex min-h-0 flex-col overflow-y-auto"
    >
      <div className="space-y-3 border-b p-4">
        <span className="bg-selected text-link flex size-10 items-center justify-center rounded-[10px]">
          <RecordIcon recordType={row.key.recordType} className="size-5" />
        </span>
        <h2 className="text-[15px] font-semibold wrap-anywhere">{row.label}</h2>
        {chat ? (
          <Link
            href={chat.meta.goToHref}
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            {chat.meta.goToLabel}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        ) : null}
      </div>
      <section aria-labelledby="details-remarks" className="border-b p-4">
        <h3
          id="details-remarks"
          className="text-muted-foreground mb-2 text-xs font-semibold"
        >
          Remarks here{" "}
          <span className="tabular-nums">
            {row.conversation.threads.length}
          </span>
        </h3>
        <ul className="space-y-2">
          {row.conversation.threads.map((t) => {
            const raiser = nameOf(raisers.get(t.id));
            const assignee = nameOf(t.assignee_id);
            const latest =
              row.latest && row.latest.thread_id === t.id
                ? row.latest.body
                : null;
            return (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => onFocusThread(t.id)}
                  aria-pressed={focusThreadId === t.id}
                  className={cn(
                    "hover:bg-accent w-full rounded-lg border p-2 text-left text-xs",
                    focusThreadId === t.id && "border-primary bg-selected",
                  )}
                >
                  <span className="flex flex-wrap items-center gap-1.5">
                    <StatusChip enumName="thread_status" value={t.status} />
                    <span className="font-medium">
                      {enumLabel("thread_type", t.type)}
                    </span>
                    {isOverdue(t) ? (
                      <span className="text-destructive font-medium">
                        Overdue
                      </span>
                    ) : null}
                  </span>
                  <span className="text-muted-foreground mt-1 block">
                    {raiser ?? "Someone"}
                    {assignee ? ` to ${assignee}` : ""}
                    {t.due_at ? ` · reply by ${formatDateTime(t.due_at)}` : ""}
                  </span>
                  {latest ? (
                    <span className="mt-1 block">{clip(latest, 80)}</span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-labelledby="details-people" className="p-4">
        <h3
          id="details-people"
          className="text-muted-foreground mb-2 text-xs font-semibold"
        >
          People{" "}
          {people ? (
            <span className="tabular-nums">{people.length}</span>
          ) : null}
        </h3>
        {failed ? (
          <p className="text-muted-foreground text-xs">
            The people could not be loaded.
          </p>
        ) : !people ? (
          <p className="text-muted-foreground text-xs">Loading…</p>
        ) : (
          <ul className="space-y-1.5">
            {people.map((p) => (
              <li key={p.id} className="flex items-center gap-2 text-sm">
                <span
                  aria-hidden="true"
                  className="bg-selected text-link flex size-7.5 items-center justify-center rounded-full text-[11px] font-semibold"
                >
                  {initials(p.name)}
                </span>
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                <span className="text-muted-foreground text-xs">
                  {p.roles.map((r) => ROLE_WORD[r] ?? r).join(", ")}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-muted-foreground mt-3 text-xs">
          Everyone who can open this record can read and reply.
        </p>
      </section>
    </aside>
  );
}
