import { z } from "zod";
import { ENUM_VALUES } from "@/lib/enums";
import { istDateKey, parseRupees } from "@/lib/format";
import { istLocalToIso } from "../../tasks/_lib/schema";
import { basis, checkTerms, percent } from "./performance";

/**
 * The sales forms (docs/09 §6). Every form sends strings; these schemas turn
 * them into what the database stores: rupees into whole paise (G-08), IST
 * wall-clock times into UTC (G-09), and an empty field into null (G-10).
 */

export const optionalText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters.`)
    .default("")
    .transform((value) => value || null);

const requiredText = (message: string, max = 2000) =>
  z
    .string(message)
    .trim()
    .min(1, message)
    .max(max, `Keep this under ${max} characters.`);

const optionalId = z
  .union([z.guid(), z.literal("")], "Choose from the list.")
  .default("")
  .transform((value) => value || null);

const LINK = "Add a full link, starting with https://";
/** https only, as the database asks, so a stored link can never run a script. */
const link = z.url({ protocol: /^https$/, error: LINK });
const optionalLink = z
  .string()
  .trim()
  .default("")
  .pipe(z.union([z.literal(""), link], LINK))
  .transform((value) => value || null);

export function realDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}
const notAfterToday = (value: string) => value <= istDateKey(new Date());

export const optionalDate = z
  .string()
  .default("")
  .refine((value) => value === "" || realDate(value), "Add a real date.")
  .transform((value) => value || null);

const pastDate = (message: string) =>
  z
    .string(message)
    .refine(realDate, message)
    .refine(notAfterToday, "This date is in the future. Use today or earlier.");

const optionalTime = z
  .string()
  .default("")
  .transform((value, ctx) => {
    if (value === "") return null;
    const iso = istLocalToIso(value);
    if (iso === null) {
      ctx.addIssue({ code: "custom", message: "Add a real date and time." });
      return z.NEVER;
    }
    return iso;
  });

/** Rupees as typed ("1,25,000") to whole paise. An empty field is "no price yet", never 0. */
export const optionalMoney = z
  .string()
  .default("")
  .transform((value, ctx) => {
    if (value.trim() === "") return null;
    const paise = parseRupees(value);
    if (paise === null || paise < 0) {
      ctx.addIssue({
        code: "custom",
        message: "Enter an amount in rupees, for example 1,25,000.",
      });
      return z.NEVER;
    }
    if (paise === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Leave this empty if there is no price yet.",
      });
      return z.NEVER;
    }
    return paise;
  });

export const months = z
  .string()
  .trim()
  .default("")
  .refine(
    (value) =>
      value === "" ||
      (/^\d{1,3}$/.test(value) && Number(value) >= 1 && Number(value) <= 120),
    "Enter whole months, from 1 to 120.",
  )
  .transform((value) => (value === "" ? null : Number(value)));

/** Codes joined by commas (the check box group of RecordForm). */
const services = z
  .string()
  .default("")
  .transform((value) => value.split(",").filter((code) => code !== ""))
  .refine(
    (codes) => codes.every((code) => /^[a-z0-9_]+$/.test(code)),
    "Choose services from the list.",
  )
  .transform((codes) => (codes.length > 0 ? codes : null));

export const dealSchema = z.object({
  company_name: requiredText("Add the company name.", 200),
  contact_name: optionalText(200),
  contact_email: z
    .union(
      [z.literal(""), z.email()],
      "Add a full email address, or leave it empty.",
    )
    .default("")
    .transform((value) => value || null),
  contact_phone: optionalText(40),
  source: z.enum(ENUM_VALUES.lead_source, "Choose where the lead came from."),
  source_detail: optionalText(200),
  city: optionalText(120),
  services_interested: services,
  expected_monthly_value: optionalMoney,
  expected_term_months: months,
  qualification: z.enum(ENUM_VALUES.qualification).default("unqualified"),
  next_action: optionalText(500),
  next_action_due_on: optionalDate,
  follow_up_on: optionalDate,
  first_contacted_at: optionalTime.refine(
    (value) => value === null || Date.parse(value) <= Date.now(),
    "The first contact is in the future. Log it once it has happened.",
  ),
  competitor_context: optionalText(1000),
  owner_id: optionalId,
  account_manager_id: optionalId,
});

export const moveSchema = z
  .object({
    stage: z.enum(ENUM_VALUES.opp_stage, "Choose a stage."),
    /** The stage the page showed. */
    seen_stage: z.enum(ENUM_VALUES.opp_stage).optional(),
    note: optionalText(2000),
    lost_reason: optionalText(1000),
    nurture_until: optionalDate,
  })
  .superRefine((value, ctx) => {
    if (value.stage === "lost" && !value.lost_reason) {
      ctx.addIssue({
        code: "custom",
        path: ["lost_reason"],
        message: "Say why the deal was lost.",
      });
    }
    if (value.stage === "nurture" && !value.nurture_until) {
      ctx.addIssue({
        code: "custom",
        path: ["nurture_until"],
        message: "Add the date to follow up.",
      });
    }
  });

export const DEAL_CALL_KINDS = [
  "sales_call",
  "c1",
  "c2",
  "growth_plan",
  "negotiation",
] as const;

const plannedTime = optionalTime.refine(
  (value) => value !== null,
  "Add the date and time of the call.",
);

/** How long the meeting of a planned call lasts. */
export const CALL_MINUTES = ["30", "45", "60", "90", "120"] as const;

export const newCallSchema = z.object({
  kind: z.enum(DEAL_CALL_KINDS, "Choose the type of call."),
  scheduled_at: plannedTime,
  minutes: z
    .enum(CALL_MINUTES, "Choose from the list.")
    .default("60")
    .transform(Number),
  owner_id: optionalId,
});

/** The answers of a call form arrive as f_<key>. */
export const ANSWER = "f_";

export const callSchema = z
  .object({
    status: z.enum(ENUM_VALUES.call_status, "Choose what happened."),
    scheduled_at: plannedTime,
    held_at: optionalTime,
    owner_id: optionalId,
    decisions: optionalText(),
    next_action: optionalText(500),
    next_follow_up_at: optionalTime,
  })
  .superRefine((value, ctx) => {
    const add = (path: string, message: string) =>
      ctx.addIssue({ code: "custom", path: [path], message });
    if (value.held_at && Date.parse(value.held_at) > Date.now()) {
      add("held_at", "This time is in the future. Add when the call was held.");
    }
    if (value.status !== "completed") return;
    if (!value.held_at) add("held_at", "Add when the call was held.");
    if (!value.owner_id) add("owner_id", "Add who took the call.");
  });

/**
 * An account review (docs/02 F7). A time still to come is a plan, not a
 * review that was held: the database refuses the second.
 */
export const reviewSchema = z
  .object({
    at: plannedTime.transform((value) => value ?? ""),
    summary: optionalText(4000),
    next_action: optionalText(500),
  })
  .superRefine((value, ctx) => {
    const held = Date.parse(value.at) <= Date.now();
    if (held && !value.summary) {
      ctx.addIssue({
        code: "custom",
        path: ["summary"],
        message: "Add what was said in the review.",
      });
    }
    if (!held && value.summary) {
      ctx.addIssue({
        code: "custom",
        path: ["summary"],
        message:
          "This review is still to come. Add the summary once it was held.",
      });
    }
  });

/** What the 5-second draft of a call form keeps: words only, never the outcome. */
export const callDraftSchema = z.object({
  decisions: optionalText(),
  next_action: optionalText(500),
});

export const PLAN_STATUS = [
  "draft",
  "presented",
  "accepted",
  "revised",
] as const;

export const growthPlanSchema = z
  .object({
    status: z.enum(PLAN_STATUS, "Choose a status."),
    prepared_by: optionalId,
    presented_by: optionalId,
    presented_on: optionalDate,
    summary: optionalText(4000),
    proposed_actions: requiredText("Add the proposed actions.", 4000),
    file_url: optionalLink,
  })
  .superRefine((value, ctx) => {
    if (value.status !== "draft" && !value.presented_on) {
      ctx.addIssue({
        code: "custom",
        path: ["presented_on"],
        message: "Add the date the plan was presented.",
      });
    }
    if (value.presented_on && !notAfterToday(value.presented_on)) {
      ctx.addIssue({
        code: "custom",
        path: ["presented_on"],
        message:
          "This date is in the future. Record the plan once it was presented.",
      });
    }
  });

export const proposalSchema = z.object({
  brief_sent_at: optionalTime.refine(
    (value) => value === null || Date.parse(value) <= Date.now(),
    "This time is in the future. Add when the brief was sent.",
  ),
  value: optionalMoney,
  monthly_value: optionalMoney,
  term_months: months,
  services,
  file_url: optionalLink,
  valid_until: optionalDate,
  decision_due_on: optionalDate,
});

/** A proposal is saved and sent; nobody approves its amount (Q-15, 2026-12-25). */
export const PROPOSAL_MOVES = ["sent", "accepted", "rejected"] as const;
export type ProposalMove = (typeof PROPOSAL_MOVES)[number];

export const followUpSchema = z.object({
  at: optionalTime.refine(
    (value) => value !== null && Date.parse(value) <= Date.now(),
    "Add when you spoke to the client: now or earlier.",
  ),
  channel: z.enum(ENUM_VALUES.contact_channel, "Choose how you reached them."),
  outcome: requiredText("Add what the client said."),
  next_follow_up_on: optionalDate,
});

export const sowSchema = z
  .object({
    file_url: optionalLink,
    start_on: optionalDate,
    end_on: optionalDate,
    reporting_cadence: optionalText(500),
  })
  .superRefine((value, ctx) => {
    if (value.start_on && value.end_on && value.end_on < value.start_on) {
      ctx.addIssue({
        code: "custom",
        path: ["end_on"],
        message: "The end date is before the start date.",
      });
    }
  });

export const sowLineSchema = z.object({
  service_id: z.guid("Choose a service."),
  deliverable: requiredText("Add what is delivered.", 500),
  quantity_per_month: z
    .string()
    .trim()
    .default("")
    .refine(
      (value) => value === "" || /^\d{1,6}(\.\d{1,2})?$/.test(value),
      "Enter a number, for example 12.",
    )
    // Sent as text: Postgres reads the numeric exactly.
    .transform((value) => value || null),
  unit: optionalText(100),
  owner_department_id: optionalId,
  timeline: optionalText(500),
  exclusions: optionalText(),
  acceptance_criteria: optionalText(),
  goal_metric: optionalText(500),
});

export const sowSentSchema = z.object({
  sent_on: pastDate("Add the date it was sent."),
});

export const sowSignedSchema = z.object({
  signed_on: pastDate("Add the date the client signed."),
  client_signatory: requiredText("Add who signed for the client.", 200),
  signed_file_url: z.string(LINK).trim().pipe(link),
});

/** The performance terms, as the contract forms ask them (withTerms makes the column). */
export const termFields = {
  perf_basis: basis,
  perf_rate: percent,
  perf_cap: optionalMoney,
};

export const contractSchema = z
  .object({
    number: optionalText(80),
    pricing_model: z.enum(ENUM_VALUES.pricing_model, "Choose a pricing model."),
    start_on: z
      .string("Add the start date.")
      .refine(realDate, "Add the start date."),
    end_on: optionalDate,
    term_months: months,
    monthly_fee: optionalMoney,
    one_time_fee: optionalMoney,
    ...termFields,
  })
  .superRefine((value, ctx) => {
    checkTerms(value, ctx);
    if (value.end_on && value.end_on < value.start_on) {
      ctx.addIssue({
        code: "custom",
        path: ["end_on"],
        message: "The end date is before the start date.",
      });
    }
  });

export const contractLineSchema = z
  .object({
    service_id: z.guid("Choose a service."),
    monthly_fee: optionalMoney,
    one_time_fee: optionalMoney,
    start_on: optionalDate,
    end_on: optionalDate,
  })
  .refine(
    (line) => !line.start_on || !line.end_on || line.end_on >= line.start_on,
    {
      path: ["end_on"],
      message: "The end date is before the start date.",
    },
  );

export const contractSignedSchema = z.object({
  signed_on: pastDate("Add the date the deed was signed."),
  signed_deed_url: optionalLink,
});

export function fieldErrors(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  }
  return fields;
}
