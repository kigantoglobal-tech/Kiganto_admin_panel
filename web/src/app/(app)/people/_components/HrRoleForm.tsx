"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import { withdrawHrRole } from "../actions";

/** The Business Head takes it back while the Founder has not decided. */
export function WithdrawHrRole({ id }: { id: string }) {
  const [state, action, pending] = useActionState(
    keepTyped(withdrawHrRole, "harmless"),
    {},
  );
  return (
    <form
      action={action}
      aria-label="Take back the HR role"
      className="flex flex-wrap items-center gap-3"
    >
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="outline" disabled={pending}>
        {pending ? "Taking it back" : "Take it back"}
      </Button>
      {state.error ? (
        <p role="alert" className="text-status-critical text-sm">
          {state.error}
        </p>
      ) : state.saved ? (
        <p role="status" className="text-status-ok text-sm">
          {state.message}
        </p>
      ) : null}
    </form>
  );
}
