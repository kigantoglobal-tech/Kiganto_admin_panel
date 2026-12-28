import { type AppRole, enumLabel, ENUM_VALUES } from "@/lib/enums";
import { toRupeesString } from "@/lib/format";
import { isoToIstLocal } from "../../tasks/_lib/schema";
import type { SalesAccess } from "../_lib/access";
import type { Deal, DealPage, Option } from "../_lib/data";
import type { Values } from "../_lib/errors";
import { isLead } from "../_lib/lead-model";
import type { FieldSpec } from "./RecordForm";

/** What the sales forms ask, and a saved record as form values. */

export const NONE: Option = { value: "", label: "Not chosen" };

export function enumOptions(
  name: "lead_source" | "qualification" | "contact_channel" | "pricing_model",
): Option[] {
  return ENUM_VALUES[name].map((value) => ({
    value,
    label: enumLabel(name, value as never),
  }));
}

export function peopleOptions(
  people: DealPage["people"],
  roles: readonly AppRole[],
  none = "Nobody yet",
  /** Someone already named who is no longer in the list stays choosable. */
  keep?: { id: string | null; names: Record<string, string> },
): Option[] {
  const options = people
    .filter((person) => roles.includes(person.role))
    .map((person) => ({ value: person.id, label: person.name }));
  if (keep?.id && !options.some((option) => option.value === keep.id)) {
    options.push({
      value: keep.id,
      label: keep.names[keep.id] ?? "Someone you cannot see",
    });
  }
  return [{ value: "", label: none }, ...options];
}

/** One chase of a sent proposal: on the deal, and on /sales beside the ones that wait. */
export const FOLLOW_UP_FIELDS: FieldSpec[] = [
  {
    name: "at",
    label: "When (IST)",
    type: "datetime-local",
    required: true,
  },
  {
    name: "channel",
    label: "How",
    type: "select",
    options: enumOptions("contact_channel"),
  },
  {
    name: "outcome",
    label: "What the client said",
    type: "textarea",
    required: true,
  },
  {
    name: "next_follow_up_on",
    label: "Follow up again on",
    type: "date",
    hint: "Empty means 3 days later.",
  },
];

/** The people who take calls and present plans. */
export const CALLERS: readonly AppRole[] = [
  "founder",
  "business_head",
  "sales_head",
  "sales_exec",
  "account_manager",
  "team_lead",
];

export const money = (value: number | null) =>
  value === null ? "" : toRupeesString(value);
export const time = (value: string | null) =>
  value === null ? "" : isoToIstLocal(new Date(value));
export const words = (value: string | number | null | undefined) =>
  value === null || value === undefined ? "" : String(value);

export function dealFields(
  access: SalesAccess,
  services: Option[],
  people: DealPage["people"],
  deal?: Deal,
  names: Record<string, string> = {},
): FieldSpec[] {
  return [
    { name: "company_name", label: "Company", required: true },
    { name: "contact_name", label: "Contact name" },
    { name: "contact_email", label: "Contact email", type: "email" },
    { name: "contact_phone", label: "Contact phone", type: "tel" },
    {
      name: "source",
      label: "Source",
      type: "select",
      required: true,
      options: [
        { value: "", label: "Choose a source" },
        ...enumOptions("lead_source"),
      ],
    },
    {
      name: "source_detail",
      label: "Source detail",
      hint: "Campaign, referrer or event.",
    },
    { name: "city", label: "City" },
    {
      name: "qualification",
      label: "Qualification",
      type: "select",
      // Disqualifying needs a reason, so it has its own form (P2-T09).
      hint:
        deal && isLead(deal.stage)
          ? "To disqualify the lead, use the Lead section."
          : undefined,
      options: enumOptions("qualification").filter(
        (option) =>
          option.value !== "disqualified" ||
          deal?.qualification === "disqualified",
      ),
    },
    {
      name: "services_interested",
      label: "Services of interest",
      type: "checks",
      options: services,
    },
    {
      name: "expected_monthly_value",
      label: "Expected a month (rupees)",
      type: "money",
      hint: "Leave it empty if it is not known yet.",
    },
    {
      name: "expected_term_months",
      label: "Expected term (months)",
      type: "number",
    },
    { name: "next_action", label: "Next step", wide: true },
    { name: "next_action_due_on", label: "Next step due", type: "date" },
    { name: "follow_up_on", label: "Next follow-up", type: "date" },
    {
      name: "first_contacted_at",
      label: "First contact (IST)",
      type: "datetime-local",
    },
    {
      name: "competitor_context",
      label: "Competitors",
      type: "textarea",
      hint: "Who else is in the running, or who won instead.",
    },
    ...(access.assignOwner
      ? [
          {
            name: "owner_id",
            label: "Lead owner",
            type: "select" as const,
            options: peopleOptions(
              people,
              ["sales_exec", "sales_head"],
              "No owner yet",
              { id: deal?.owner_id ?? null, names },
            ),
          },
        ]
      : []),
    ...(access.assignManager
      ? [
          {
            name: "account_manager_id",
            label: "Account Manager",
            type: "select" as const,
            options: peopleOptions(
              people,
              ["account_manager"],
              "Not named yet",
              { id: deal?.account_manager_id ?? null, names },
            ),
          },
        ]
      : []),
  ];
}

export function dealValues(deal: Deal): Values {
  return {
    company_name: deal.company_name,
    contact_name: words(deal.contact_name),
    contact_email: words(deal.contact_email),
    contact_phone: words(deal.contact_phone),
    source: deal.source,
    source_detail: words(deal.source_detail),
    city: words(deal.city),
    qualification: deal.qualification ?? "unqualified",
    services_interested: (deal.services_interested ?? []).join(","),
    expected_monthly_value: money(deal.expected_monthly_value),
    expected_term_months: words(deal.expected_term_months),
    next_action: words(deal.next_action),
    next_action_due_on: words(deal.next_action_due_on),
    follow_up_on: words(deal.follow_up_on),
    first_contacted_at: time(deal.first_contacted_at),
    competitor_context: words(deal.competitor_context),
    owner_id: words(deal.owner_id),
    account_manager_id: words(deal.account_manager_id),
  };
}
