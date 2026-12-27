import Link from "next/link";
import { type AppRole, roleLabel } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { loadHrRole } from "../_lib/data";
import { WithdrawHrRole } from "./HrRoleForm";
import { Card } from "./PeopleParts";

/**
 * Somebody the Business Head made HR is not HR before the Founder approves
 * (user decision, 2026-12-27; docs/04 §3 note 15): what they are meanwhile and
 * what is waited for. For the Founder, the Business Head and HR, as the
 * database answers; nothing for anyone else.
 */
export async function HrRoleWaits({
  person,
}: {
  person: { id: string; role: AppRole };
}) {
  const asked = await loadHrRole(person.id);
  if (asked === "error")
    return (
      <p role="status" className="text-sm">
        Whether they wait for the HR role could not be loaded. Try again in a
        moment.
      </p>
    );
  if (asked === null || person.role === "hr") return null;
  if (asked.status === "declined")
    return (
      <Card id="hr-role" title="HR role refused">
        <p className="max-w-prose text-sm break-words">
          {`The Founder refused it${asked.decided_at ? ` on ${formatDateTime(asked.decided_at)}` : ""}${asked.decision_note ? `: ${asked.decision_note}` : ""}. Their role stays ${roleLabel(person.role)}.`}
        </p>
      </Card>
    );
  if (asked.status !== "pending") return null;
  return (
    <Card id="hr-role" title="Waits for the Founder to become HR">
      <p className="max-w-prose text-sm break-words">
        {`Their role is ${roleLabel(person.role)} now, with none of HR's rights. They become HR when the Founder approves. Asked by ${asked.asked_by}, ${formatDateTime(asked.asked_at)}.`}
      </p>
      {asked.can_decide ? (
        <p className="text-sm">
          <Link
            href={`/people?setup_request=${asked.id}`}
            className="text-link underline underline-offset-4"
          >
            Approve or refuse it
          </Link>
        </p>
      ) : null}
      {asked.can_withdraw ? <WithdrawHrRole id={asked.id} /> : null}
    </Card>
  );
}
