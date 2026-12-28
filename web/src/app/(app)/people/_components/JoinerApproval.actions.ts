"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { joinerMessage } from "./JoinerSetupPanel.messages";

/**
 * Server Functions of the joiner sheet approval (P1-T21 round 2, user
 * decision "approval first"). For a role HR does not add alone, Create sends
 * the sheet to the Business Head (or the Founder); they read the whole sheet
 * in the centred window and approve or decline it. The read is
 * public.joiner_sheet_review and the decision public.decide_joiner_setup:
 * both work out again who may read and decide (G-04). The sheet never holds
 * the private step, so the review never shows it.
 */

export interface JoinerReviewRequest {
  label: string;
  approverName: string | null;
  withSheet: boolean;
}

export interface JoinerReview {
  id: string;
  /** Which version of the sheet this is: the decision names it. */
  version: string;
  status: "draft" | "submitted" | "created" | "cancelled";
  fullName: string;
  displayName: string | null;
  workEmail: string;
  role: string | null;
  department: string | null;
  unit: string | null;
  manager: string | null;
  joiningOn: string | null;
  designation: string | null;
  employeeCode: string | null;
  employmentType: string | null;
  location: string | null;
  workPhone: string | null;
  probationEndsOn: string | null;
  workingDays: number[];
  dailyUpdateRequired: boolean | null;
  capacityPointsPerWeek: number | null;
  tools: string[];
  policies: string[];
  introMeetingAt: string | null;
  buddy: string | null;
  welcomeNote: string | null;
  requests: JoinerReviewRequest[];
  problems: string[];
  warnings: string[];
  submittedAt: string | null;
  submittedBy: string | null;
  approverName: string | null;
  onBehalfOfName: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  personId: string | null;
  canDecide: boolean;
}

export type ReviewResult =
  { ok: true; review: JoinerReview } | { ok: false; message: string };
export type JoinerDecideResult =
  | { ok: true; outcome: "created" | "declined" }
  /** `review`: the sheet is another one now, and this is it. */
  | { ok: false; message: string; review?: JoinerReview };

const id = z.guid();
const str = z.string().nullable().catch(null);
const reviewSchema = z.object({
  id: z.string(),
  version: z.string().min(1),
  status: z.enum(["draft", "submitted", "created", "cancelled"]),
  full_name: z.string(),
  display_name: str,
  work_email: z.string(),
  role: str,
  department: str,
  unit: str,
  manager: str,
  joining_on: str,
  designation: str,
  employee_code: str,
  employment_type: str,
  location: str,
  work_phone: str,
  probation_ends_on: str,
  working_days: z.array(z.number()).nullable().catch(null),
  daily_update_required: z.boolean().nullable().catch(null),
  capacity_points_per_week: z.number().nullable().catch(null),
  tools: z.array(z.string()).catch([]),
  policies: z.array(z.string()).catch([]),
  intro_meeting_at: str,
  buddy: str,
  welcome_note: str,
  requests: z
    .array(
      z.object({
        label: z.string().catch("Setup request"),
        approver_name: str,
        with_sheet: z.boolean().catch(false),
      }),
    )
    .catch([]),
  problems: z.array(z.string()).catch([]),
  warnings: z.array(z.string()).catch([]),
  submitted_at: str,
  submitted_by: str,
  approver_name: str,
  on_behalf_of_name: str,
  decided_at: str,
  decision_note: str,
  person_id: str,
  can_decide: z.boolean().catch(false),
});

/** The database's review as the window shows it; null when it does not fit. */
export async function parseReview(
  value: unknown,
): Promise<JoinerReview | null> {
  const parsed = reviewSchema.safeParse(value);
  if (!parsed.success) return null;
  const r = parsed.data;
  return {
    id: r.id,
    version: r.version,
    status: r.status,
    fullName: r.full_name,
    displayName: r.display_name,
    workEmail: r.work_email,
    role: r.role,
    department: r.department,
    unit: r.unit,
    manager: r.manager,
    joiningOn: r.joining_on,
    designation: r.designation,
    employeeCode: r.employee_code,
    employmentType: r.employment_type,
    location: r.location,
    workPhone: r.work_phone,
    probationEndsOn: r.probation_ends_on,
    workingDays: r.working_days ?? [],
    dailyUpdateRequired: r.daily_update_required,
    capacityPointsPerWeek: r.capacity_points_per_week,
    tools: r.tools,
    policies: r.policies,
    introMeetingAt: r.intro_meeting_at,
    buddy: r.buddy,
    welcomeNote: r.welcome_note,
    requests: r.requests.map((q) => ({
      label: q.label,
      approverName: q.approver_name,
      withSheet: q.with_sheet,
    })),
    problems: r.problems,
    warnings: r.warnings,
    submittedAt: r.submitted_at,
    submittedBy: r.submitted_by,
    approverName: r.approver_name,
    onBehalfOfName: r.on_behalf_of_name,
    decidedAt: r.decided_at,
    decisionNote: r.decision_note,
    personId: r.person_id,
    canDecide: r.can_decide,
  };
}

async function signedIn(): Promise<boolean> {
  try {
    await requireMe();
    return true;
  } catch (error) {
    if (error instanceof MeUnavailableError) return false;
    throw error;
  }
}

const NO_ACCESS_CHECK = "Kiganto OS could not check your access. Try again.";

export async function loadJoinerReview(input: unknown): Promise<ReviewResult> {
  if (!(await signedIn())) return { ok: false, message: NO_ACCESS_CHECK };
  const parsed = id.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "Check the link you opened" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("joiner_sheet_review", {
    p_setup_id: parsed.data,
  });
  if (error) return { ok: false, message: joinerMessage("load", error) };
  const review = data ? await parseReview(data) : null;
  if (!review) {
    return {
      ok: false,
      message:
        "This joiner sheet is not shared with you, or it does not exist.",
    };
  }
  return { ok: true, review };
}

const decideSchema = z.strictObject({
  id,
  /** The version that was read: the database decides no other. */
  seen: z.string().min(1).max(64),
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
});

export async function decideJoinerSetup(
  input: unknown,
): Promise<JoinerDecideResult> {
  if (!(await signedIn())) return { ok: false, message: NO_ACCESS_CHECK };
  const parsed = decideSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the decision" };
  if (!parsed.data.approve && !parsed.data.note) {
    return { ok: false, message: "Add a note to decline" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("decide_joiner_setup", {
    p_setup_id: parsed.data.id,
    p_seen: parsed.data.seen,
    p_approve: parsed.data.approve,
    p_note: parsed.data.note || undefined,
  });
  if (error) {
    // Changed, declined, cancelled or sent again since: show it as it is now.
    const now = await supabase.rpc("joiner_sheet_review", {
      p_setup_id: parsed.data.id,
    });
    const review = now.data ? await parseReview(now.data) : null;
    return review && review.version !== parsed.data.seen
      ? {
          ok: false,
          message: `This sheet was changed after you opened it, so nothing was done now. Below is how it is now${review.canDecide ? ": read it, then decide" : ""}.`,
          review,
        }
      : { ok: false, message: joinerMessage("approve", error) };
  }
  revalidatePath("/people");
  return { ok: true, outcome: data === "created" ? "created" : "declined" };
}
