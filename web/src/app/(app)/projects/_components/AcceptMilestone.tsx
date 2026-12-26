"use client";

import { useActionState } from "react";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import { FormMessage } from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import { acceptMilestone } from "../actions";

/** Accept one milestone. The database writes the time and the person. */
export function AcceptMilestone({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState<RegisterFormState, FormData>(
    acceptMilestone,
    {},
  );
  return (
    <form action={action} className="flex flex-col items-start gap-1">
      <input type="hidden" name="id" value={id} />
      <Button
        type="submit"
        size="sm"
        variant="outline"
        disabled={pending}
        aria-label={`Accept ${name}`}
      >
        {pending ? "Accepting" : "Accept"}
      </Button>
      <FormMessage state={state} />
    </form>
  );
}
