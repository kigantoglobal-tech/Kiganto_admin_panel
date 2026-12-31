"use client";

import { useEffect, useState } from "react";
import { listenToPerson } from "@/components/notifications/realtime";

/**
 * A number that goes up when something in one of the person's chats changed:
 * the hint "chats" on their own channel (it says no more than that), the
 * connection that is back, and the tab that is looked at again.
 */
export function useChatNews(personId: string): number {
  const [news, setNews] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    // A message is several hints: they are one read.
    const bump = () => {
      timer ??= setTimeout(() => {
        timer = null;
        setNews((n) => n + 1);
      }, 80);
    };
    const stop = listenToPerson(personId, (hint) => {
      if (hint === "chats") bump();
    });
    const seen = () => {
      if (document.visibilityState === "visible") bump();
    };
    window.addEventListener("online", bump);
    document.addEventListener("visibilitychange", seen);
    return () => {
      stop();
      if (timer) clearTimeout(timer);
      window.removeEventListener("online", bump);
      document.removeEventListener("visibilitychange", seen);
    };
  }, [personId]);
  return news;
}
