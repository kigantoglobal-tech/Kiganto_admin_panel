"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { LOGIN_PATH, SIGNOUT_PATH } from "@/lib/supabase/routes";
import {
  hasKnownSubscription,
  reconcilePush,
  releaseBrowserPush,
} from "./push";

const SIGN_OUT_CAP_MS = 2000;

/**
 * Keeps a push subscription from outliving the session (security review M1).
 * In the root layout, so it covers every page, the ones outside the app shell
 * (/no-access, /login) included:
 *
 * - Any Sign out form: when this browser holds a subscription, the person's
 *   row is marked expired while the session still exists and the browser
 *   subscription is stopped, then the form is sent (never more than 2 s
 *   later). With no subscription the form goes at once, untouched.
 * - The sign-in page: nobody is signed in, so a subscription left behind (a
 *   session that expired or was revoked) is stopped.
 *
 * The signed-in shell checks the owner on every load (NotificationsProvider).
 */
export function PushSessionGuard() {
  // On every visit to the sign-in page, full load or client navigation. The
  // root layout wraps this in <Suspense>, which usePathname() needs there.
  const pathname = usePathname();
  useEffect(() => {
    if (pathname === LOGIN_PATH || pathname.startsWith(`${LOGIN_PATH}/`))
      void reconcilePush(null).catch(() => {});
  }, [pathname]);

  useEffect(() => {
    let releasing = false;
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      if (form.getAttribute("action") !== SIGNOUT_PATH) return;
      if (releasing || !hasKnownSubscription()) return;
      event.preventDefault();
      releasing = true;
      void Promise.race([
        releaseBrowserPush().catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, SIGN_OUT_CAP_MS)),
      ]).finally(() => {
        // submit() sends the form without another submit event.
        form.submit();
      });
    };
    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, []);

  return null;
}
