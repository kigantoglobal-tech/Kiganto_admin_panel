"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { listenToPerson } from "@/components/notifications/realtime";
import { checkSession, useConnection } from "@/lib/connection";
import type { AppRole } from "@/lib/enums";
import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { watchHands } from "./busy";
import { createLiveEngine, type LiveView, NOT_YET } from "./engine";
import { type LivePage, livePageOf } from "./pages";
import { listenToPage } from "./realtime";

/**
 * "Live · updated 3:42 pm" at the top right of a page, and what is behind it
 * (Q-49): the page reads itself again when somebody changed something it
 * shows. It is part of the frame (AppShell), so pages do nothing for it. When
 * and when not: engine.ts.
 */
export function LiveUpdates({
  role,
  personId,
}: {
  role: AppRole;
  personId: string;
}) {
  const page = livePageOf(usePathname(), role);
  return page ? <Live key={page} page={page} personId={personId} /> : null;
}

function pageElement(): HTMLElement | null {
  return document.getElementById("main");
}

const notYet = () => NOT_YET;

function Live({ page, personId }: { page: LivePage; personId: string }) {
  const router = useRouter();
  const [reading, startReading] = useTransition();
  const [hands] = useState(() =>
    typeof document === "undefined" ? null : watchHandsLater(),
  );
  const [engine] = useState(() =>
    createLiveEngine({
      listen: (on) => listenToPage(page, on),
      refresh: () => startReading(() => router.refresh()),
      canRead: async () => (await checkSession()) === "signed-in",
      busy: () => hands?.busy() ?? false,
      hidden: () => document.visibilityState === "hidden",
    }),
  );
  const view = useSyncExternalStore(engine.subscribe, engine.view, notYet);

  useEffect(() => {
    const unwatch = hands?.start();
    engine.start();
    // The first page of this kind was read just now.
    engine.read();
    // What concerns one person alone (a decision, a request) comes on their own channel.
    const alone =
      page === "overview" || page === "home"
        ? listenToPerson(personId, (what) => {
            if (what === "notifications") engine.hint();
          })
        : null;
    document.addEventListener("visibilitychange", engine.seen);
    return () => {
      document.removeEventListener("visibilitychange", engine.seen);
      alone?.();
      engine.stop();
      unwatch?.();
    };
  }, [engine, hands, page, personId]);

  // Another address of the same kind was opened: it is new, and nothing on it was touched.
  const address = `${usePathname()}?${useSearchParams()}`;
  const last = useRef(address);
  useEffect(() => {
    if (last.current === address) return;
    last.current = address;
    hands?.forget();
    engine.read();
  }, [address, engine, hands]);

  // The page was read again. Where the focus was on something that is gone, it goes to the page, not to nowhere.
  const wasReading = useRef(false);
  const focus = useRef<Element | null>(null);
  useEffect(() => {
    if (reading) focus.current = document.activeElement;
    else if (wasReading.current) {
      engine.read();
      if (
        focus.current &&
        !focus.current.isConnected &&
        document.activeElement === document.body
      )
        pageElement()?.focus({ preventScroll: true });
    }
    wasReading.current = reading;
  }, [reading, engine]);

  const offline = useConnection() !== "ok";
  return <LiveLine view={offline ? { ...view, state: "lost" } : view} />;
}

/** The watcher starts with the effect, not with the render. */
function watchHandsLater() {
  let on: ReturnType<typeof watchHands> | null = null;
  return {
    start: () => {
      on = watchHands(pageElement);
      return () => {
        on?.stop();
        on = null;
      };
    },
    busy: () => on?.busy() ?? false,
    forget: () => on?.forget(),
  };
}

const WORDS: Record<LiveView["state"], string> = {
  starting: "Updated",
  live: "Live · updated",
  lost: "Not live · updated",
};

/**
 * The line itself. It stands in the empty strip above the title, so it moves
 * nothing. Not a live region: read out at every change it would never stop,
 * and a lost connection is said by the ConnectionBanner.
 */
export function LiveLine({ view }: { view: LiveView }) {
  if (view.readAt === null) return null;
  return (
    <p
      data-live={view.state}
      data-live-read={view.readAt}
      className="text-muted-foreground absolute top-1.5 right-[clamp(16px,3vw,40px)] flex items-center gap-1.5 text-xs"
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full",
          view.state === "live" ? "bg-status-ok" : "bg-muted-foreground",
        )}
      />
      {WORDS[view.state]} {formatTime(new Date(view.readAt))}
      {view.waiting ? " · changes show when you are done" : null}
    </p>
  );
}
