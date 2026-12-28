"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { type Again, answerOr, asMessage } from "@/lib/keep-typed";
import type { SheetResult } from "../actions";

/** Runs one action of the page; says what came of it and shows the new state. */
export function useSheetAction() {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (
    action: () => Promise<SheetResult>,
    done: string,
    then?: () => void,
    // Every function of this page may be called twice: the second time changes nothing.
    again: Again = "harmless",
  ) =>
    startTransition(async () => {
      setSaid(null);
      const result = await answerOr(action(), asMessage, again);
      setSaid(
        result.ok
          ? { ok: true, text: done }
          : { ok: false, text: result.message },
      );
      if (result.ok) {
        then?.();
        router.refresh();
      }
    });
  const message = said ? (
    <p
      role={said.ok ? "status" : "alert"}
      className={
        said.ok ? "text-status-ok text-sm" : "text-status-critical text-sm"
      }
    >
      {said.text}
    </p>
  ) : null;
  return { busy, run, message };
}
