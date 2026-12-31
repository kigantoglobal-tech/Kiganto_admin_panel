import { Users } from "lucide-react";
import { initials } from "@/components/threads/model";
import { cn } from "@/lib/utils";
import type { ChatSummary } from "./model";

/** The initials of a person in a circle, as beside their messages. */
export function PersonMark({
  name,
  className,
}: {
  name: string;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-selected text-link flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold",
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

/** A person's initials for a chat of two, two people for a group. */
export function ChatIcon({
  chat,
  className,
}: {
  chat: Pick<ChatSummary, "kind" | "name">;
  className?: string;
}) {
  if (chat.kind === "direct")
    return <PersonMark name={chat.name} className={className} />;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-selected text-link flex size-8 shrink-0 items-center justify-center rounded-full",
        className,
      )}
    >
      <Users className="size-4" />
    </span>
  );
}
