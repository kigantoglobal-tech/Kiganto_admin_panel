"use client";

import { MessageSquare } from "lucide-react";
import { useRef } from "react";
import { useBadge } from "@/components/threads/BadgeProvider";
import { badgeName, type ConversationKey } from "@/components/threads/model";
import { useThreads } from "@/components/threads/PopoverProvider";
import { chatMeta } from "@/components/threads/ThreadBadge";
import { Button } from "@/components/ui/button";

/** The chat of a record as a button with its word (P:1274), where a card has room for one. Same chat as its ThreadBadge. */
export function RemarkButton({
  conversation,
  label,
  startPageKey,
  goTo,
  place,
}: {
  conversation: ConversationKey;
  label: string;
  startPageKey: string;
  goTo: string;
  place: string;
}) {
  const { counts } = useBadge(conversation);
  const { openChat } = useThreads();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <Button
      ref={button}
      type="button"
      size="sm"
      variant="outline"
      onClick={() =>
        openChat(
          {
            key: conversation,
            meta: chatMeta(conversation, { label, startPageKey, goTo, place }),
          },
          button.current,
        )
      }
    >
      <MessageSquare aria-hidden="true" />
      Remark
      {counts.open > 0 ? (
        <span
          aria-hidden="true"
          className={
            counts.unread > 0 || counts.overdue
              ? "text-status-critical font-semibold tabular-nums"
              : "tabular-nums"
          }
        >
          {counts.open}
        </span>
      ) : null}
      {/* The accessible name starts with the visible word (WCAG 2.5.3). */}
      <span className="sr-only">{`, ${badgeName(counts, label)}`}</span>
    </Button>
  );
}
