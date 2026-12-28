"use client";

import { MessageSquare } from "lucide-react";
import { useRef } from "react";
import type { ConversationKey } from "@/components/threads/model";
import { useThreadsOptional } from "@/components/threads/PopoverProvider";
import { chatMeta } from "@/components/threads/ThreadBadge";
import { Button } from "@/components/ui/button";

/** "Remarks on this task" (P:1239): the task's chat, from inside its opened row. */
export function TaskRemarks({
  taskId,
  taskKey,
  label,
  place,
}: {
  taskId: string;
  taskKey: string;
  /** "KG-1042 · Fix the brand tag", the name of the chat. */
  label: string;
  place?: string;
}) {
  const threads = useThreadsOptional();
  const button = useRef<HTMLButtonElement>(null);
  if (!threads) return null;
  const key: ConversationKey = {
    recordType: "task",
    recordId: taskId,
    pageKey: null,
    anchor: null,
  };
  return (
    <Button
      ref={button}
      type="button"
      size="sm"
      variant="outline"
      onClick={() =>
        threads.openChat(
          {
            key,
            meta: chatMeta(key, {
              label,
              place,
              startPageKey: `task:${taskKey}`,
              goTo: `/tasks/${encodeURIComponent(taskKey)}`,
            }),
          },
          button.current,
        )
      }
    >
      <MessageSquare aria-hidden="true" />
      Remarks on this task
    </Button>
  );
}
