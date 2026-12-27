"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";
import { parseDeepLink } from "@/lib/deeplink";
import { useThreads } from "./PopoverProvider";

/**
 * Links from outside the panel (email, push, a copied link) carry
 * `?thread=<id>` and maybe `&msg=<id>` (docs/03 §2 Deep links, N2, N3). On any
 * page: the page loads normally, then this reads the link, fetches the remark
 * (RLS), scrolls to its anchor and outlines it, and opens its chat. A remark
 * the person cannot read opens the no-access panel and no text is fetched.
 * `?alert=` is AlertsProvider's (components/alerts).
 */
export function DeepLinkOpener() {
  const params = useSearchParams();
  const { openThread } = useThreads();
  const handled = useRef<string | null>(null);
  const link = parseDeepLink(params);
  const threadId = link.overlay?.kind === "thread" ? link.overlay.id : null;
  const messageId =
    link.overlay?.kind === "thread" ? link.overlay.messageId : null;

  useEffect(() => {
    if (!threadId) {
      handled.current = null;
      return;
    }
    // Another message of the same remark is another link.
    const id = `${threadId}|${messageId ?? ""}`;
    if (handled.current === id) return;
    handled.current = id;
    void openThread(threadId, { messageId, fromLink: true });
  }, [threadId, messageId, openThread]);

  return null;
}
