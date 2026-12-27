import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/app/(app)/people/_components/PeopleParts";
import { loadPerson } from "@/app/(app)/people/_lib/data";
import { weekdaysText } from "@/app/(app)/people/_lib/model";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import { type AppRole, roleLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";

export const metadata: Metadata = { title: "My profile · Kiganto OS" };

const LINK = "text-link underline underline-offset-4";

/** Those whom a request to HR does not help (docs/04 §7: nobody changes their own record). */
const WHO_CHANGES: Partial<Record<AppRole, string>> = {
  hr: "Another HR person, the Business Head or the Founder changes your record.",
  business_head: "The Founder changes your record.",
  founder: "Another Founder changes your record; nobody changes their own.",
};

/**
 * My profile (Get started "Check your profile, working days and manager"):
 * what the panel has about me, to check. A person changes nothing of it here
 * (docs/04 §7: HR, the Business Head and the Founder do; the picture comes
 * from Google),
 * so the page says who to ask, and leads to what is mine to set.
 * TODO(user question, 2026-12-26): may people change their own work phone,
 * location or shown name? Today the database lets them change none of it.
 */
export default async function MyProfilePage() {
  const me = await requireMe();
  const person = await loadPerson(me.person.id);
  if (person === null || person === "error")
    return (
      <ErrorState description="Your profile could not be loaded. Try again in a moment." />
    );
  const facts: [string, ReactNode][] = [
    ["Full name", person.full_name],
    ["Shown as", person.name],
    ["Work email", person.work_email],
    ["Work phone", person.work_phone ?? "Not recorded"],
    ["Role", roleLabel(person.role)],
    ["Job title", person.designation ?? "Not recorded"],
    ["Unit", person.unit?.name ?? "Not recorded"],
    ["Department", person.department?.name ?? "No department"],
    ["Manager", person.manager?.name ?? "No manager"],
    ["Working days", weekdaysText(person.working_days)],
    [
      "Daily update",
      person.daily_update_required === false
        ? "Not asked of you"
        : "Asked on each working day",
    ],
    ["Location", person.location ?? "Not recorded"],
    ["Joined", formatDate(person.joined_on, { missing: "Not recorded" })],
  ];
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">My profile</h1>
        <p className="text-muted-foreground max-w-prose text-sm">
          Check that this is right. Your manager gets what is escalated from
          you, and your working days decide when things are due.
        </p>
      </div>
      <Card id="my-profile" title="What the panel has about you">
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {facts.map(([label, value]) => (
            <div key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="break-words">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>
      <Card id="my-changes" title="If something is wrong">
        <p className="max-w-prose text-sm">
          {WHO_CHANGES[me.role] ??
            "HR, the Business Head or the Founder changes these details; HR changes only some roles. "}
          {WHO_CHANGES[me.role] ? null : (
            <>
              Send HR a request on{" "}
              <Link href="/people?tab=hr-requests" className={LINK}>
                HR requests
              </Link>
              .
            </>
          )}
        </p>
        <p className="max-w-prose text-sm">
          Yours to set: how you are told about things, on{" "}
          <Link href="/settings" className={LINK}>
            Settings
          </Link>
          {me.role === "portal_admin" ? null : (
            <>
              , and who covers for you while you are away, on{" "}
              <Link href="/settings/delegation" className={LINK}>
                Delegation
              </Link>
            </>
          )}
          . Your joining items and leave are on{" "}
          <Link href="/people/me" className={LINK}>
            your page in People
          </Link>
          .
        </p>
      </Card>
    </div>
  );
}
