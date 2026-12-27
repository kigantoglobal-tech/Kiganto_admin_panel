"use client";

import { LogIn, WifiOff } from "lucide-react";
import { useEffect } from "react";
import { checkSession, useConnection } from "@/lib/connection";
import { LOGIN_PATH } from "@/lib/supabase/routes";

/**
 * Says that there is no connection, or no session any more (docs/09 §3). It
 * stands under the top bar and moves the page down, so it covers nothing.
 */
export function ConnectionBanner() {
  const connection = useConnection();

  // Back from signing in, in the other tab.
  useEffect(() => {
    if (connection !== "signed-out") return;
    const look = () => void checkSession();
    window.addEventListener("focus", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      window.removeEventListener("focus", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [connection]);

  return (
    // Always there: a live region added with its text is not read out.
    <div aria-live="polite" data-connection={connection}>
      {connection === "ok" ? null : (
        <p className="bg-card text-foreground flex items-start gap-2 border-b px-4 py-2 text-sm md:px-6">
          {connection === "offline" ? (
            <>
              <WifiOff
                aria-hidden="true"
                className="text-status-attention mt-0.5 size-4 shrink-0"
              />
              <span>
                You are offline. Nothing can be saved now. Keep this page open:
                what you typed stays here until the connection is back.
              </span>
            </>
          ) : (
            <>
              <LogIn
                aria-hidden="true"
                className="text-status-attention mt-0.5 size-4 shrink-0"
              />
              <span>
                You are signed out. Keep this page open: what you typed stays
                here.{" "}
                <a
                  href={LOGIN_PATH}
                  target="_blank"
                  rel="noopener"
                  className="text-link underline underline-offset-4"
                >
                  Sign in in a new tab
                </a>
                , then come back and save.
              </span>
            </>
          )}
        </p>
      )}
    </div>
  );
}
