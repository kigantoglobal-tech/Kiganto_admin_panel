import Link from "next/link";
import { Card } from "@/app/(app)/people/_components/PeopleParts";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import type { AppRole } from "@/lib/enums";
import { roleLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { loadLeadChoices } from "../_lib/data";
import {
  FOLLOWS,
  type LeadPost,
  leadVerb,
  problemText,
  setsLeads,
} from "../_lib/leads";
import { LeadForm } from "./LeadForm";

const HERE = "/admin/people-roles";
export const LEADS = `${HERE}?view=leads`;
const LINK = "text-link underline underline-offset-4";
const TH = "px-3 py-2 font-medium";
const TD = "px-3 py-2 align-top";

/** Every department and unit with who leads it, problems first in words, never only in colour. */
export function LeadsList({
  posts,
  role,
}: {
  posts: readonly LeadPost[];
  role: AppRole;
}) {
  if (posts.length === 0)
    return (
      <EmptyState title="No departments yet">
        The Portal Admin loads units and departments under Imports.
      </EmptyState>
    );
  const wrong = posts.filter((p) => p.problem).length;
  const change = setsLeads(role);
  return (
    <>
      <p role="status" className="max-w-prose text-sm">
        {wrong === 0
          ? "Every department has a lead who fits."
          : wrong === 1
            ? "1 needs a look: it has no lead, or one who does not fit."
            : `${wrong} need a look: they have no lead, or one who does not fit.`}{" "}
        {change
          ? "Handoffs, approvals, alerts, recurring work and KPIs follow the lead."
          : "The Founder and the Business Head set who leads."}
      </p>
      <div
        className="focus-visible:ring-ring/50 relative overflow-x-auto rounded-xl border outline-none focus-visible:ring-3"
        role="region"
        aria-label="Who leads what"
        tabIndex={0}
      >
        <table className="w-full min-w-[36rem] text-[13px]">
          <thead className="bg-muted/40 text-muted-foreground text-left">
            <tr>
              {["Unit or department", "Led by", "Last change"].map((h) => (
                <th key={h} scope="col" className={TH}>
                  {h}
                </th>
              ))}
              {change ? (
                <th scope="col" className={TH}>
                  <span className="sr-only">Change</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {posts.map((post) => (
              <tr
                key={`${post.scope}:${post.id}`}
                data-post={post.id}
                data-problem={post.problem ? "" : undefined}
                className="border-t"
              >
                <td className={TD}>
                  <span
                    className={post.scope === "unit" ? "font-semibold" : "pl-4"}
                  >
                    {post.scope === "unit"
                      ? `${post.name}, the unit`
                      : post.name}
                  </span>
                  <span
                    className={`text-muted-foreground block text-xs ${post.scope === "unit" ? "" : "pl-4"}`}
                  >
                    {post.people === 1 ? "1 person" : `${post.people} people`}
                  </span>
                </td>
                <td className={`${TD} max-w-xs break-words`}>
                  <Holder post={post} />
                </td>
                <td className={`${TD} text-muted-foreground`}>
                  {post.changed_at
                    ? `${formatDate(post.changed_at)}, ${post.changed_by}`
                    : "Not recorded"}
                </td>
                {change ? (
                  <td className={TD}>
                    <Link
                      href={`${LEADS}&${post.scope}=${post.id}`}
                      className={LINK}
                      aria-label={`Change who ${leadVerb(post.scope)} ${post.name}`}
                    >
                      Change
                    </Link>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Holder({ post }: { post: LeadPost }) {
  const problem = problemText(post);
  return (
    <>
      {post.person_id ? (
        <span className="block">
          {post.person_name}
          <span className="text-muted-foreground block text-xs">
            {post.person_role ? roleLabel(post.person_role) : ""}
            {post.leaves_on
              ? `, last working day ${formatDate(post.leaves_on)}`
              : ""}
          </span>
        </span>
      ) : post.scope === "unit" ? (
        <span className="text-muted-foreground">
          No head. Its alerts go to the Business Head.
        </span>
      ) : null}
      {problem ? (
        <span className="text-status-critical block font-medium">
          {problem}
        </span>
      ) : null}
    </>
  );
}

/** One department or unit: who leads it, what follows and what stays, and the form for those who set it. */
export async function OnePost({
  post,
  role,
}: {
  post: LeadPost | undefined;
  role: AppRole;
}) {
  const back = (
    <Link href={LEADS} className={`${LINK} text-sm font-medium`}>
      Back to who leads what
    </Link>
  );
  if (!post)
    return (
      <NoAccess title="No such department or unit" actions={back}>
        It is not in use any more, or the link is wrong.
      </NoAccess>
    );
  if (!setsLeads(role))
    return (
      <NoAccess title="You can look, but not change this" actions={back}>
        The Founder and the Business Head set who leads a department or a unit.
      </NoAccess>
    );
  const choices = await loadLeadChoices(post.scope, post.id);
  const unit = post.scope === "unit";
  return (
    <>
      <div className="flex flex-col gap-1">
        <h2 className="text-xl font-semibold break-words">{post.name}</h2>
        <p className="text-muted-foreground text-sm">
          {unit ? "A unit" : `A department of ${post.unit_name}`}
        </p>
        <p>{back}</p>
      </div>
      <Card id="lead-now" title={unit ? "Who heads it" : "Who leads it"}>
        <div className="text-sm">
          <Holder post={post} />
        </div>
        {choices === null ? (
          <ErrorState description="The people who can lead it could not be loaded. Nothing was changed. Try again in a moment." />
        ) : (
          <>
            {choices.length === 0 ? (
              <p className="max-w-prose text-sm">
                Nobody fits yet.{" "}
                {unit ? (
                  "Give someone the role Operations Head or Digital Marketing Head first."
                ) : (
                  <>
                    Make someone{" "}
                    <Link
                      href={`${HERE}?department=${post.id}`}
                      className={LINK}
                    >
                      in this department
                    </Link>{" "}
                    the Team Lead first.
                  </>
                )}
              </p>
            ) : null}
            <LeadForm
              key={post.id}
              scope={post.scope}
              id={post.id}
              name={post.name}
              current={{ person_id: post.person_id }}
              holder={post.person_name}
              choices={choices}
            />
          </>
        )}
      </Card>
      <Card id="lead-follows" title="What follows, and what stays">
        <p className="text-sm">These go to the new one at once:</p>
        <ul className="flex max-w-prose list-disc flex-col gap-1 pl-5 text-sm">
          {FOLLOWS[post.scope].map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="max-w-prose text-sm break-words">
          {post.person_name
            ? `These stay with ${post.person_name}: tasks, reviews, brands and remarks that are with them already, the people who report to them, and their role. `
            : "Work that is with somebody already stays with them, and so does who reports to whom. "}
          {post.person_id ? (
            <Link href={`/handover?person=${post.person_id}`} className={LINK}>
              Hand over their work
            </Link>
          ) : null}
        </p>
      </Card>
    </>
  );
}
