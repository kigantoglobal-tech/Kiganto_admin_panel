"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { Json, TablesUpdate } from "@/types/database";
import { influencerErrorMessage } from "./_lib/errors";
import type { FormState } from "./_lib/form-state";
import { RATE_FORMATS, rateCard } from "./_lib/model";
import { BASE, check, readForm, saveChanged } from "./_lib/save";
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
  type Rates,
  rateCardOf,
  resultsSchema,
  rightsSchema,
  updateOutreachSchema,
} from "./_lib/schema";
import {
  assessStart,
  campaignStart,
  checkStart,
  contactStart,
  feeStart,
  outreachStart,
  planStart,
  profileStart,
  resultsStart,
  rightsStart,
} from "./_lib/start";

/**
 * Influencer writes (docs/02 F13), as the signed-in person: the policies and
 * guards decide who writes what and which step comes next. Contact details
 * go only into the creators table: never into a message, an alert or a URL.
 *
 * A form over a stored row saves through saveChanged: only the fields that
 * were changed, and never over somebody else's newer value.
 */

/** The answer to a write: a row that did not change is a refusal, not a success. */
function answer(
  {
    data,
    error,
  }: {
    data: unknown[] | null;
    error?: { code?: string; message?: string } | null;
  },
  what: string,
  values: Record<string, string>,
  stale = `You cannot make this change to this ${what}.`,
): FormState {
  if (error) return { error: influencerErrorMessage(error, what), values };
  if (!data || data.length === 0) return { error: stale, values };
  revalidatePath(BASE, "layout");
  return { saved: true };
}

// ---------------------------------------------------------------- creators

/** Splits the four rate fields off the row. */
function withoutRates<T extends Rates>(data: T) {
  const row = { ...data } as Record<string, unknown>;
  for (const { id } of RATE_FORMATS) delete row[`rate_${id}`];
  return row as Omit<T, keyof Rates>;
}

export async function createCreator(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(newCreatorSchema, sent);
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
      values: sent.values,
    };
  revalidatePath(BASE, "layout");
  return openMade(`${BASE}/creators/${data.id}`);
}

export async function saveProfile(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(profileSchema, sent);
  if ("state" in form) return form.state;
  const { data } = form;
  return saveChanged<Parameters<typeof profileStart>[0]>(sent, data, {
    table: "creators",
    columns:
      "name, handle, platform, profile_url, sector_id, categories, city, followers, avg_views, engagement_rate, rate_card",
    start: profileStart,
    what: "creator",
    patch: (changed, row) => {
      const patch: Record<string, unknown> = {};
      const stored = rateCard(row.rate_card);
      const rates = Object.fromEntries(
        RATE_FORMATS.map(({ id }) => [`rate_${id}`, stored[id] ?? null]),
      ) as Rates;
      for (const name of changed) {
        if (name in rates) {
          const rate = name as keyof Rates;
          rates[rate] = data[rate];
          patch.rate_card = rateCardOf(rates, stored);
        } else patch[name] = data[name as keyof typeof data];
      }
      return patch;
    },
  });
}

export async function saveContact(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(contactSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<Parameters<typeof contactStart>[0]>(sent, form.data, {
    table: "creators",
    view: "creators_public",
    columns: "contact_email, contact_phone, manager_name",
    start: contactStart,
    what: "creator",
  });
}

/** The lead side: the score after a campaign, and "do not use". */
export async function saveAssessment(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(assessSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<Parameters<typeof assessStart>[0]>(sent, form.data, {
    table: "creators",
    columns: "internal_score, status",
    start: assessStart,
    what: "creator",
  });
}

// ---------------------------------------------------------------- outreach

export async function logOutreach(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const me = await requireMe();
  const sent = readForm(formData);
  const form = check(logOutreachSchema, sent);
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
        values: sent.values,
      };
    brandId = data.brand_id;
  }
  return answer(
    await supabase
      .from("creator_outreach")
      .insert({
        creator_id,
        brand_id: brandId,
        campaign_id: campaignId,
        channel,
        follow_up_on,
        by_id: me.person.id,
      })
      .select("id"),
    "outreach",
    sent.values,
  );
}

/** The reply, the next follow-up and the outcome, which closes it (the database then ends the follow-up). */
export async function updateOutreach(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(updateOutreachSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<Parameters<typeof outreachStart>[0]>(sent, form.data, {
    table: "creator_outreach",
    columns: "responded, follow_up_on, outcome",
    start: outreachStart,
    what: "outreach",
    // A closed contact takes no follow-up, so somebody else's outcome matters here.
    rests: { follow_up_on: ["outcome"] },
  });
}

// ---------------------------------------------------------------- campaigns

export async function createCampaign(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(newCampaignSchema, sent);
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
      values: sent.values,
    };
  revalidatePath(BASE, "layout");
  return openMade(`${BASE}/campaigns/${data.id}`);
}

export async function saveCampaign(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(campaignSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<Parameters<typeof campaignStart>[0]>(sent, form.data, {
    table: "influencer_campaigns",
    columns: "name, objective, budget, start_on, end_on, owner_id, status",
    start: campaignStart,
    what: "campaign",
  });
}

// ---------------------------------------------------------------- a creator in a campaign

export async function addCreator(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(addCreatorSchema, sent);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  return answer(
    await supabase.from("campaign_creators").insert(form.data).select("id"),
    "campaign",
    sent.values,
  );
}

const MOVED =
  "This has changed since you opened the page, or you cannot change it. Reload the page.";

/** A change that is made only while what the page showed still holds. */
async function updateEntry(
  id: string,
  patch: TablesUpdate<"campaign_creators">,
  values: Record<string, string>,
  seen: { status: string; updated_at?: string },
): Promise<FormState> {
  const supabase = await createClient();
  let query = supabase.from("campaign_creators").update(patch).eq("id", id);
  for (const [column, value] of Object.entries(seen))
    if (value !== undefined) query = query.eq(column as "id", value);
  return answer(await query.select("id"), "creator", values, MOVED);
}

/**
 * One step of the pipeline. Approving also records the Team Lead's approval
 * of the content, against the deliverables the page showed.
 */
export async function moveEntry(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(moveSchema, sent);
  if ("state" in form) return { error: "Choose a step." };
  const { id, from, to, deliverables } = form.data;
  if (to !== "approved")
    return updateEntry(id, { status: to }, sent.values, { status: from });
  const supabase = await createClient();
  const { data: now } = await supabase
    .from("campaign_creators")
    .select("deliverables, updated_at")
    .eq("id", id)
    .maybeSingle();
  if (
    !now ||
    planStart({ ...now, due_on: null, received_on: null }).deliverables.replace(
      /\r\n?/g,
      "\n",
    ) !== deliverables
  )
    return { error: MOVED, values: sent.values };
  return updateEntry(id, { status: to, approved: true }, sent.values, {
    status: from,
    updated_at: now.updated_at,
  });
}

export async function goLive(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(goLiveSchema, sent);
  if ("state" in form) return form.state;
  return updateEntry(
    form.data.id,
    { status: "live", live_url: form.data.live_url },
    sent.values,
    { status: "approved" },
  );
}

type EntryRow<S extends (row: never) => unknown> = Parameters<S>[0];

/** What they post and when. */
export async function savePlan(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(planSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<EntryRow<typeof planStart>>(sent, form.data, {
    table: "campaign_creators",
    columns: "deliverables, due_on, received_on",
    start: planStart,
    what: "creator",
  });
}

/** The agreed fee, in paise (G-08): the Team Lead's (spec). */
export async function saveFee(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(feeSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<EntryRow<typeof feeStart>>(sent, form.data, {
    table: "campaign_creators",
    columns: "fee",
    start: feeStart,
    what: "creator",
  });
}

export async function saveDisclosure(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(disclosureSchema, sent);
  if ("state" in form) return form.state;
  const { seen, ...data } = form.data;
  // The check is of the post the page showed.
  sent.was.live_url = sent.values.live_url = seen;
  return saveChanged<EntryRow<typeof checkStart>>(sent, data, {
    table: "campaign_creators",
    columns: "disclosure_ok, live_url",
    start: checkStart,
    what: "creator",
    rests: { disclosure: ["live_url"] },
    patch: () => ({ disclosure_ok: data.disclosure }),
  });
}

export async function saveResults(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(resultsSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<EntryRow<typeof resultsStart>>(sent, form.data, {
    table: "campaign_creators",
    columns: "live_url, reach, engagements, clicks, leads",
    start: resultsStart,
    what: "creator",
  });
}

export async function saveRights(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(rightsSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<EntryRow<typeof rightsStart>>(sent, form.data, {
    table: "campaign_creators",
    columns: "usage_rights_until, rights_doc_url",
    start: rightsStart,
    what: "creator",
  });
}
