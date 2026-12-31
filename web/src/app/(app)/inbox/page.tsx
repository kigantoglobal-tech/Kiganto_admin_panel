import type { Metadata } from "next";
import { InboxLayout } from "@/components/notifications/InboxLayout";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";

export const metadata: Metadata = { title: "Inbox" };

const uuidOf = (value: string | string[] | undefined): string | null =>
  typeof value === "string" && isUuid(value) ? value.toLowerCase() : null;

/**
 * The Inbox (docs/03 §4, G-15): a messenger over the whole content area. The
 * list, the chat and the details read in the browser as the person (RLS).
 */
export default async function InboxPage({
  searchParams,
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireMe({ next: "/inbox" });
  const asked = await searchParams;
  // ?chat=<id>&msg=<id> comes from a push or a link (Q-51); whether it opens is the database's to say.
  const chatId = uuidOf(asked?.chat);
  const messageId = uuidOf(asked?.msg);
  const tab = asked?.tab;
  return (
    <InboxLayout
      initialTab={
        !chatId && (tab === "alerts" || tab === "updates") ? tab : "chats"
      }
      initialChat={chatId ? { chatId, messageId } : null}
    />
  );
}
