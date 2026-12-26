"use client";

import { useActionState } from "react";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import { FormMessage } from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import type { EnumValue } from "@/lib/enums";
import { acceptMilestone } from "../actions";

/** Accept one milestone. The database writes the time and the person. */
export function AcceptMilestone({
  id,
  name,
  status,
}: {
  id: string;
  name: string;
  /** The status shown beside the button. */
  status: EnumValue<"milestone_status">;
}) {
  const [state, action, pending] = useActionState<RegisterFormState, FormData>(
    acceptMilestone,
    {},
  );
  return (
    <form action={action} className="flex flex-col items-start gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status} />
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
