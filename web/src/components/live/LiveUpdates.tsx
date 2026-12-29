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
import { copyReadAt, noteRead, onLateCopy } from "@/components/layout/WayBack";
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
  const path = usePathname();
  const page = livePageOf(path, role);
  // The Inbox reads itself.
  if (path === "/inbox") return null;
  return <Live key={page ?? ""} page={page} personId={personId} />;
}

function pageElement(): HTMLElement | null {
  return document.getElementById("main");
}

const notYet = () => NOT_YET;
const toNothing = () => () => {};

/** Without a `page` (People, Hiring, Admin) it is silent, and reads only what Back or Forward brought. */
function Live({ page, personId }: { page: LivePage | null; personId: string }) {
  const router = useRouter();
  const [reading, startReading] = useTransition();
  const [hands] = useState(() =>
    typeof document === "undefined" ? null : watchHandsLater(),
  );
  const [engine] = useState(() =>
    createLiveEngine({
      listen: page ? (on) => listenToPage(page, on) : toNothing,
      refresh: () => startReading(() => router.refresh()),
      canRead: async () => (await checkSession()) === "signed-in",
      busy: () => hands?.busy() ?? false,
      hidden: () => document.visibilityState === "hidden",
    }),
  );
  const view = useSyncExternalStore(engine.subscribe, engine.view, notYet);

  /** A page was opened. Back and Forward show the copy of before: the line says how old it is, and it is read again. */
  const [opened] = useState(() => () => {
    const copy = copyReadAt();
    engine.read(copy ?? undefined);
    if (copy !== null) engine.catchUp();
    else noteRead();
  });

  useEffect(() => {
    const unwatch = hands?.start();
    engine.start();
    opened();
    // What concerns one person alone (a decision, a request) comes on their own channel.
    const alone =
      page === "overview" || page === "home"
        ? listenToPerson(personId, (what) => {
            if (what === "notifications") engine.hint();
          })
        : null;
    if (page) document.addEventListener("visibilitychange", engine.seen);
    return () => {
      document.removeEventListener("visibilitychange", engine.seen);
      alone?.();
      engine.stop();
      unwatch?.();
    };
  }, [engine, hands, opened, page, personId]);

  // A browser without the Navigation API says too late that it was Back.
  useEffect(() => onLateCopy(opened), [opened]);

  // Another address of the same kind was opened: it is new, and nothing on it was touched.
  const address = `${usePathname()}?${useSearchParams()}`;
  const last = useRef(address);
  useEffect(() => {
    if (last.current === address) return;
    last.current = address;
    hands?.forget();
    opened();
  }, [address, hands, opened]);

  // The page was read again. Where the focus was on something that is gone, it goes to the page, not to nowhere.
  const wasReading = useRef(false);
  const focus = useRef<Element | null>(null);
  useEffect(() => {
    if (reading) focus.current = document.activeElement;
    else if (wasReading.current) {
      noteRead(true);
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
  if (!page) return null;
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
 * The line itself, at the right of the row above the page that AppShell keeps
 * for it. Not a live region: read out at every change it would never stop,
 * and a lost connection is said by the ConnectionBanner.
 */
export function LiveLine({ view }: { view: LiveView }) {
  if (view.readAt === null) return null;
  return (
    <p
      data-live={view.state}
      data-live-read={view.readAt}
      className="text-muted-foreground ml-auto flex max-w-full min-w-0 items-center gap-1.5 text-xs leading-4"
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          view.state === "live" ? "bg-status-ok" : "bg-muted-foreground",
        )}
      />
      {/* On a phone both do not fit in one line, and the page would move while somebody types. */}
      <span>
        <span className={view.waiting ? "max-sm:sr-only" : undefined}>
          {WORDS[view.state]} {formatTime(new Date(view.readAt))}
        </span>
        {view.waiting ? (
          <>
            <span className="max-sm:sr-only"> · </span>
            changes show when you are done
          </>
        ) : null}
      </span>
    </p>
  );
}
