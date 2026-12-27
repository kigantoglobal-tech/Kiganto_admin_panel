"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import {
  refreshReport,
  reopenReport,
  type ReportState,
  sendReport,
} from "../actions";

/** What came of the last press. */
export function Outcome({ state }: { state: ReportState }) {
  if (state.error)
    return (
      <p role="alert" className="text-status-critical text-sm">
        {state.error}
      </p>
    );
  return (
    <p
      role="status"
      className={state.done ? "text-status-ok text-sm" : "sr-only"}
    >
      {state.done ?? ""}
    </p>
  );
}

const ACTIONS = {
  refresh: { run: refreshReport, label: "Read the numbers again", main: false },
  send: { run: sendReport, label: "Send to the client", main: true },
  again: {
    run: sendReport,
    label: "Send to those who do not have it",
    main: true,
  },
  reopen: { run: reopenReport, label: "Back to draft", main: false },
  correct: { run: reopenReport, label: "Correct this report", main: false },
} as const;

/** One button that changes the report, with a line that says what will happen. */
export function ReportAction({
  id,
  kind,
  children,
}: {
  id: string;
  kind: keyof typeof ACTIONS;
  children?: React.ReactNode;
}) {
  const { run, label, main } = ACTIONS[kind];
  const [state, action, pending] = useActionState<ReportState, FormData>(
    keepTyped(run, "harmless"),
    {},
  );
  return (
    <form
      action={action}
      aria-label={label}
      className="flex flex-col items-start gap-2"
    >
      <input type="hidden" name="id" value={id} />
      {children ? (
        <p className="text-muted-foreground max-w-2xl text-sm">{children}</p>
      ) : null}
      <Button
        type="submit"
        variant={main ? "default" : "outline"}
        disabled={pending}
      >
        {pending ? "One moment" : label}
      </Button>
      <Outcome state={state} />
    </form>
  );
}
