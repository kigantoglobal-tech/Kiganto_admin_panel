"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { Json, TablesInsert, TablesUpdate } from "@/types/database";
import { influencerErrorMessage } from "./_lib/errors";
import { rateCard, RATE_FORMATS } from "./_lib/model";
import {
  addCreatorSchema,
  assessSchema,
  campaignSchema,
  contactSchema,
  disclosureSchema,
  feeSchema,
  goLiveSchema,
  logOutreachSchema,
  moveSchema,
  newCampaignSchema,
  newCreatorSchema,
  planSchema,
  profileSchema,
  rateCardOf,
  resultsSchema,
  rightsSchema,
  updateOutreachSchema,
} from "./_lib/schema";

/**
 * Influencer writes (docs/02 F13), as the signed-in person: the policies and
 * guards decide who writes what and which step comes next. Contact details
 * go only into the creators table: never into a message, an alert or a URL.
 */

const BASE = "/agency/influencers";

function read<S extends z.ZodType>(
  schema: S,
  formData: FormData,
):
  | { data: z.output<S>; values: Record<string, string> }
  | { state: RegisterFormState } {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !name.startsWith("$"))
      values[name] = value;
  const parsed = schema.safeParse(values);
  if (parsed.success) return { data: parsed.data, values };
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  return {
    state: {
      fields,
      values,
      error: fields.id ?? "Check the marked fields.",
    },
  };
}

type Changed = { error?: { code?: string; message?: string } | null };

/** The answer to an update: a row that did not change is a refusal, not a success. */
function answer(
  { data, error }: Changed & { data: unknown[] | null },
  what: string,
  values: Record<string, string>,
  stale = `You cannot make this change to this ${what}.`,
): RegisterFormState {
  if (error) return { error: influencerErrorMessage(error, what), values };
  if (!data || data.length === 0) return { error: stale, values };
  revalidatePath(BASE, "layout");
  return { saved: true };
}

// ---------------------------------------------------------------- creators

type RateValues = Parameters<typeof rateCardOf>[0];

/** Splits the four rate fields off the row. */
function withoutRates<T extends RateValues>(data: T) {
  const row = { ...data } as Record<string, unknown>;
  for (const { id } of RATE_FORMATS) delete row[`rate_${id}`];
  return row as Omit<T, keyof RateValues>;
}

export async function createCreator(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(newCreatorSchema, formData);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("creators")
    .insert({
      ...withoutRates(form.data),
      rate_card: rateCardOf(form.data) as Json,
    })
    .select("id")
    .single();
  if (error || !data)
    return {
      error: influencerErrorMessage(error, "creator"),
      values: form.values,
    };
  revalidatePath(BASE, "layout");
  redirect(`${BASE}/creators/${data.id}`);
}

export async function saveProfile(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(profileSchema, formData);
  if ("state" in form) return form.state;
  const { id, ...patch } = withoutRates(form.data);
  const supabase = await createClient();
  const stored = await supabase
    .from("creators")
    .select("rate_card")
    .eq("id", id)
    .maybeSingle();
  if (stored.error || !stored.data)
    return {
      error: influencerErrorMessage(stored.error, "creator"),
      values: form.values,
    };
  return answer(
    await supabase
      .from("creators")
      .update({
        ...patch,
        rate_card: rateCardOf(
          form.data,
          rateCard(stored.data.rate_card),
        ) as Json,
      })
      .eq("id", id)
      .select("id"),
    "creator",
    form.values,
  );
}

export async function saveContact(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(contactSchema, formData);
  if ("state" in form) return form.state;
  const { id, ...patch } = form.data;
  const supabase = await createClient();
  return answer(
    await supabase.from("creators").update(patch).eq("id", id).select("id"),
    "creator",
    form.values,
  );
}

/** The lead side: the score after a campaign, and "do not use". */
export async function saveAssessment(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(assessSchema, formData);
  if ("state" in form) return form.state;
  const { id, ...patch } = form.data;
  const supabase = await createClient();
  return answer(
    await supabase.from("creators").update(patch).eq("id", id).select("id"),
    "creator",
    form.values,
  );
}

// ---------------------------------------------------------------- outreach

export async function logOutreach(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  const me = await requireMe();
  const form = read(logOutreachSchema, formData);
  if ("state" in form) return form.state;
  const { about, creator_id, channel, follow_up_on } = form.data;
  const [kind, target] = about.split(":");
  const supabase = await createClient();
  let brandId = kind === "brand" ? target : null;
  const campaignId = kind === "campaign" ? target : null;
  if (campaignId) {
    const { data } = await supabase
      .from("influencer_campaigns")
      .select("brand_id")
      .eq("id", campaignId)
      .maybeSingle();
    if (!data)
      return {
        fields: { about: "Choose from the list." },
        values: form.values,
      };
    brandId = data.brand_id;
  }
  // follow_up_on is newer than the generated types (20261225170000).
  const row = {
    creator_id,
    brand_id: brandId,
    campaign_id: campaignId,
    channel,
    follow_up_on,
    by_id: me.person.id,
  } as TablesInsert<"creator_outreach">;
  return answer(
    await supabase.from("creator_outreach").insert(row).select("id"),
    "outreach",
    form.values,
  );
}

/** The reply, the next follow-up and the outcome, which closes it. */
export async function updateOutreach(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(updateOutreachSchema, formData);
  if ("state" in form) return form.state;
  const { id, creator_id, responded, follow_up_on, outcome } = form.data;
  const supabase = await createClient();
  return answer(
    await supabase
      .from("creator_outreach")
      .update({
        responded,
        outcome,
        // An outcome ends the follow-up.
        follow_up_on: outcome ? null : follow_up_on,
      } as TablesUpdate<"creator_outreach">)
      .eq("id", id)
      .eq("creator_id", creator_id)
      .select("id"),
    "outreach",
    form.values,
  );
}

// ---------------------------------------------------------------- campaigns

export async function createCampaign(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(newCampaignSchema, formData);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("influencer_campaigns")
    .insert(form.data)
    .select("id")
    .single();
  if (error || !data)
    return {
      error:
        error?.code === "42501"
          ? "You cannot add a campaign on this brand. Ask to be added to the brand first."
          : influencerErrorMessage(error, "campaign"),
      values: form.values,
    };
  revalidatePath(BASE, "layout");
  redirect(`${BASE}/campaigns/${data.id}`);
}

export async function saveCampaign(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(campaignSchema, formData);
  if ("state" in form) return form.state;
  const { id, ...patch } = form.data;
  const supabase = await createClient();
  return answer(
    await supabase
      .from("influencer_campaigns")
      .update(patch)
      .eq("id", id)
      .select("id"),
    "campaign",
    form.values,
  );
}

// ---------------------------------------------------------------- a creator in a campaign

export async function addCreator(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(addCreatorSchema, formData);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  return answer(
    await supabase.from("campaign_creators").insert(form.data).select("id"),
    "campaign",
    form.values,
  );
}

async function updateEntry(
  id: string,
  patch: TablesUpdate<"campaign_creators">,
  values: Record<string, string>,
  /** Values the page showed: the change is only made while they still hold. */
  seen: { status?: string; live_url?: string } = {},
): Promise<RegisterFormState> {
  const supabase = await createClient();
  let query = supabase.from("campaign_creators").update(patch).eq("id", id);
  if (seen.status)
    query = query.eq("status", seen.status as NonNullable<typeof patch.status>);
  if (seen.live_url) query = query.eq("live_url", seen.live_url);
  return answer(
    await query.select("id"),
    "creator",
    values,
    seen.status || seen.live_url
      ? "This has changed since you opened the page, or you cannot change it. Reload the page."
      : undefined,
  );
}

/** One step of the pipeline. Approving also records the Team Lead's approval of the content. */
export async function moveEntry(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(moveSchema, formData);
  if ("state" in form) return { error: "Choose a step." };
  const { id, from, to } = form.data;
  return updateEntry(
    id,
    to === "approved" ? { status: to, approved: true } : { status: to },
    form.values,
    { status: from },
  );
}

export async function goLive(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(goLiveSchema, formData);
  if ("state" in form) return form.state;
  return updateEntry(
    form.data.id,
    { status: "live", live_url: form.data.live_url },
    form.values,
    { status: "approved" },
  );
}

/** What they post and when. The days are sent only when the form showed them. */
export async function savePlan(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(planSchema, formData);
  if ("state" in form) return form.state;
  const { id, days, deliverables, due_on, received_on } = form.data;
  return updateEntry(
    id,
    {
      deliverables,
      ...(days === "none" ? {} : { due_on }),
      ...(days === "both" ? { received_on } : {}),
    },
    form.values,
  );
}

/** The agreed fee, in paise (G-08): the Team Lead's (spec). */
export async function saveFee(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(feeSchema, formData);
  if ("state" in form) return form.state;
  return updateEntry(form.data.id, { fee: form.data.fee }, form.values);
}

export async function saveDisclosure(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(disclosureSchema, formData);
  if ("state" in form) return form.state;
  const { id, disclosure, seen } = form.data;
  return updateEntry(id, { disclosure_ok: disclosure }, form.values, {
    live_url: seen,
  });
}

export async function saveResults(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(resultsSchema, formData);
  if ("state" in form) return form.state;
  const { id, ...patch } = form.data;
  return updateEntry(id, patch, form.values);
}

export async function saveRights(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(rightsSchema, formData);
  if ("state" in form) return form.state;
  const { id, ...patch } = form.data;
  return updateEntry(id, patch, form.values);
}
