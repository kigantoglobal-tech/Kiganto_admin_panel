"use client";

import { BellRing, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  isPushFailure,
  PUSH_FAILURE_TEXT,
  pushState,
  turnOnPush,
} from "./push";

/**
 * Asks once for browser notifications, after the person's first remark is
 * assigned to them (docs/08 Web Push: never on first visit). Hidden when push
 * is not set up (no VAPID public key), not supported, already decided in the
 * browser, or dismissed by this person on this device.
 */
export function PushPrompt({
  personId,
  eligible,
}: {
  personId: string;
  eligible: boolean;
}) {
  const storageKey = `kiganto.push.prompt.${personId}`;
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!eligible) return;
    let live = true;
    try {
      if (window.localStorage.getItem(storageKey)) return;
    } catch {
      return;
    }
    void pushState()
      .then((state) => {
        if (live && state === "off" && Notification.permission === "default")
          setShow(true);
      })
      .catch(() => {
        // The server could not be asked: not offered this time.
      });
    return () => {
      live = false;
    };
  }, [eligible, storageKey]);

  function dismiss() {
    try {
      window.localStorage.setItem(storageKey, "dismissed");
    } catch {
      // Shown again next time.
    }
    setShow(false);
  }

  if (!show) return null;
  return (
    <section
      aria-label="Browser notifications"
      className="bg-card text-card-foreground fixed bottom-24 left-4 z-40 flex w-[360px] max-w-[calc(100vw-2rem)] items-start gap-3 rounded-xl border p-3 shadow-lg md:bottom-4"
    >
      <BellRing
        aria-hidden="true"
        className="text-link mt-0.5 size-5 shrink-0"
      />
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-sm font-semibold">Get messages on this device?</p>
        <p className="text-muted-foreground text-xs">
          Kiganto OS can tell you when somebody writes to you or gives you a
          remark, even when this tab is closed. You can change it any time in
          Settings.
        </p>
        {message ? (
          <p role="status" className="text-xs">
            {message}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const result = await turnOnPush(personId);
              setBusy(false);
              if (result === "on") dismiss();
              else if (result === "denied") {
                setMessage(
                  "Notifications are blocked for this site in your browser settings.",
                );
                window.setTimeout(dismiss, 4000);
              } else if (isPushFailure(result)) {
                // Nothing is stored and the browser keeps no subscription, so Turn on stays (QA D1).
                setMessage(PUSH_FAILURE_TEXT[result]);
              } else setMessage("That did not work. Try again from Settings.");
            }}
          >
            Turn on
          </Button>
          <Button size="sm" variant="outline" onClick={dismiss}>
            Not now
          </Button>
        </div>
      </div>
      <button
        type="button"
        onClick={dismiss}
        className="hover:bg-accent flex size-8 items-center justify-center rounded-lg"
      >
        <X aria-hidden="true" className="size-4" />
        <span className="sr-only">Dismiss</span>
      </button>
    </section>
  );
}
