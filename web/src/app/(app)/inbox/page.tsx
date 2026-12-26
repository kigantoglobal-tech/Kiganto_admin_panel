import type { Metadata } from "next";
import { InboxLayout } from "@/components/notifications/InboxLayout";
import { requireMe } from "@/lib/auth/require-me";

export const metadata: Metadata = { title: "Inbox" };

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
  const tab = (await searchParams)?.tab;
  return (
    <InboxLayout
      initialTab={tab === "alerts" || tab === "updates" ? tab : "chats"}
    />
  );
}
