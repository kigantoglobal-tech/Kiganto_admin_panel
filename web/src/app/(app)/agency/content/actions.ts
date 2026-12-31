"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "../_lib/form-state";
import {
  check,
  type DbError,
  readForm,
  saveChanged,
  type Sent,
} from "../_lib/save";
import { contentErrorMessage } from "./_lib/errors";
import { type ContentFormat, fromLocalTime, textToPoints } from "./_lib/model";
import {
  accountSchema,
  correctSchema,
  liveSchema,
  moveSchema,
  newAccountSchema,
  newPostSchema,
  newTemplateSchema,
  peopleSchema,
  postSchema,
  qcSchema,
  reviewSchema,
  shortPostSchema,
  templateSchema,
} from "./_lib/schema";
import {
  accountStart,
  liveStart,
  peopleStart,
  postStart,
  templateStart,
} from "./_lib/start";

/**
 * Content writes (docs/02 F11), as the signed-in person: the policies and the guards of 20261226180000 decide who
 * writes what, which status comes next, and the QC gate.
 *
 * A form over a stored row saves through saveChanged: only the fields that were changed, never over somebody else's
 * newer value. A check or an answer is for one version of the post (content_version): the database refuses it when the
 * post has changed since the page was read.
 */
const BASE = "/agency/content";
const MOVED =
  "The post has moved on since you opened the page. Load it again to see where it is now.";

/** The answer to a write: a row that did not change is a refusal, not a success. */
function answer(
  { data, error }: { data: unknown[] | null; error: DbError | null },
  what: string,
  values: Record<string, string>,
  stale = `You cannot make this change to this ${what}.`,
): FormState {
  if (error) return { error: contentErrorMessage(error, what), values };
  if (!data || data.length === 0) return { error: stale, values };
  revalidatePath(BASE, "layout");
  return { saved: true };
}

/** One update of one row, only while what the page showed still holds. */
async function update(
  table: "content_items" | "social_accounts" | "qc_templates",
  id: string,
  patch: Record<string, unknown>,
  seen: Record<string, string | number> = {},
) {
  const supabase = await createClient();
  let query = supabase
    .from(table as "content_items")
    .update(patch as never)
    .eq("id", id);
  for (const [column, value] of Object.entries(seen))
    query = query.eq(column as "id", String(value));
  return query.select("id");
}

// ---------------------------------------------------------------- posts

/** Adds the post and opens it, or says why not with what was typed. */
async function insertPost(
  row: {
    brand_id: string;
    owner_id: string;
    title: string;
    format: ContentFormat;
    planned_publish_at: string;
    caption?: string | null;
    designer_id?: string | null;
    social_account_id?: string | null;
  },
  values: Record<string, string>,
): Promise<FormState> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("content_items")
    .insert(row)
    .select("id")
    .single();
  if (error || !data)
    return {
      error:
        error?.code === "42501" && !/owner/.test(error.message)
          ? "You cannot add a post for this brand. Ask to be added to the brand first."
          : contentErrorMessage(error, "post"),
      values,
    };
  revalidatePath(BASE, "layout");
  return openMade(`${BASE}/${data.id}`);
}

export async function createPost(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const me = await requireMe();
  const sent = readForm(formData);
  const form = check(newPostSchema, sent);
  if ("state" in form) return form.state;
  const { owner_id, ...data } = form.data;
  return insertPost(
    { ...data, owner_id: owner_id ?? me.person.id },
    sent.values,
  );
}

/** The short form beside the calendar: the person's own post, the rest is filled in on its page. */
export async function createShortPost(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const me = await requireMe();
  const sent = readForm(formData);
  const form = check(shortPostSchema, sent);
  if ("state" in form) return form.state;
  const { day, time, ...data } = form.data;
  return insertPost(
    {
      ...data,
      owner_id: me.person.id,
      planned_publish_at: fromLocalTime(`${day}T${time}`)!,
    },
    sent.values,
  );
}

type Row<S extends (row: never) => unknown> = Parameters<S>[0];

export async function savePost(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(postSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<Row<typeof postStart>>(sent, form.data, {
    table: "content_items",
    base: BASE,
    errorMessage: contentErrorMessage,
    columns:
      "title, format, social_account_id, planned_publish_at, caption, studio_item_id, asset_url, sow_item_id",
    start: postStart,
    what: "post",
  });
}

/** Owner and designer: the Team Lead's (spec). */
export async function savePeople(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(peopleSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<Row<typeof peopleStart>>(sent, form.data, {
    table: "content_items",
    base: BASE,
    errorMessage: contentErrorMessage,
    columns: "owner_id, designer_id",
    start: peopleStart,
    what: "post",
  });
}

export async function movePost(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(moveSchema, sent);
  if ("state" in form) return { error: "Choose where the post goes." };
  const { id, from, to } = form.data;
  return answer(
    await update("content_items", id, { status: to }, { status: from }),
    "post",
    sent.values,
    MOVED,
  );
}

/** The post went out: its link and time, and Published when QC has passed. */
export async function publishPost(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(liveSchema, sent);
  if ("state" in form) return form.state;
  const { id, ...live } = form.data;
  return answer(
    await update(
      "content_items",
      id,
      { status: "published", ...live },
      { status: "scheduled" },
    ),
    "post",
    sent.values,
    MOVED,
  );
}

/** A post that went out without QC: said, not hidden. The status waits for the check. */
export async function recordLive(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(liveSchema, sent);
  if ("state" in form) return form.state;
  const { id, published_url, published_at } = form.data;
  if (!published_url)
    return {
      fields: { published_url: "Add the link to the live post." },
      values: sent.values,
      error: "Check the marked fields.",
    };
  const supabase = await createClient();
  return answer(
    await supabase
      .from("content_items")
      .update({
        published_url,
        published_at: published_at ?? new Date().toISOString(),
      })
      .eq("id", id)
      .is("published_at", null)
      .select("id"),
    "post",
    sent.values,
    MOVED,
  );
}

/** Another link or time for a post that is live. */
export async function saveLive(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(liveSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<Row<typeof liveStart>>(sent, form.data, {
    table: "content_items",
    base: BASE,
    errorMessage: contentErrorMessage,
    columns: "published_url, published_at",
    start: liveStart,
    what: "post",
  });
}

/** The Team Lead: it did not go out after all. */
export async function takeBackLive(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const id = String(formData.get("id"));
  if (!UUID.test(id)) return { error: MOVED };
  const supabase = await createClient();
  return answer(
    await supabase
      .from("content_items")
      .update({ published_at: null, published_url: null })
      .eq("id", id)
      .neq("status", "published")
      .select("id"),
    "post",
    {},
    MOVED,
  );
}

/** KPI SOC-06: wrong copy, asset, tag or time went out. The Team Lead's. */
export async function saveCorrect(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(correctSchema, {
    ...sent,
    values: { publish_correct: "", ...sent.values },
  });
  if ("state" in form) return form.state;
  const { id, publish_correct } = form.data;
  return answer(
    await update("content_items", id, { publish_correct }),
    "post",
    sent.values,
  );
}

// ---------------------------------------------------------------- QC and reviews

export async function passQc(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const me = await requireMe();
  const sent = readForm(formData);
  const form = check(qcSchema, sent);
  if ("state" in form) return form.state;
  const { id, version, template_id, qc_late_reason } = form.data;
  const named = (prefix: string) =>
    Object.fromEntries(
      Object.entries(sent.values)
        .filter(([name]) => name.startsWith(prefix))
        .map(([name, value]) => [name.slice(prefix.length), value]),
    );
  return answer(
    await update("content_items", id, {
      qc_passed_by: me.person.id,
      // The words the person read go along: the database takes an answer for those only.
      qc_checklist: {
        template_id,
        version,
        questions: named("question:"),
        answers: named("answer:"),
      },
      ...(qc_late_reason === null ? {} : { qc_late_reason }),
    }),
    "post",
    sent.values,
  );
}

/** Changes at internal review, or the client's answer at client review: which one it is, the database says. */
export async function reviewPost(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const me = await requireMe();
  const sent = readForm(formData);
  const form = check(reviewSchema, sent);
  if ("state" in form) return form.state;
  const { id, version, decision, note } = form.data;
  if (decision !== "approved" && note === null)
    return {
      fields: { note: "Say what to change." },
      values: sent.values,
      error: "Check the marked fields.",
    };
  const supabase = await createClient();
  const { error } = await supabase.from("reviews").insert({
    record_type: "content_item",
    record_id: id,
    reviewer_id: me.person.id,
    decision,
    note,
    content_version: version,
  });
  if (error)
    return {
      error:
        error.code === "42501" && !/^reviews:/.test(error.message)
          ? "You cannot review this post."
          : contentErrorMessage(error, "post"),
      values: sent.values,
    };
  revalidatePath(BASE, "layout");
  return { saved: true };
}

// ---------------------------------------------------------------- accounts

const TAKEN =
  "This account is in the panel already. Look for it in the list, also under another brand.";

export async function createAccount(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(newAccountSchema, sent);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const added = await supabase
    .from("social_accounts")
    .insert(form.data)
    .select("id");
  if (added.error?.code === "23505")
    return { error: TAKEN, values: sent.values };
  return answer(added, "account", sent.values);
}

export async function saveAccount(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const id = sent.values.id ?? "";
  const form = check(accountSchema, sent);
  if ("state" in form) return form.state;
  if (!UUID.test(id)) return { error: "Load the page again." };
  return saveChanged<Row<typeof accountStart>>(
    sent,
    { id, ...form.data },
    {
      table: "social_accounts",
      base: BASE,
      errorMessage: (error, what) =>
        error?.code === "23505" ? TAKEN : contentErrorMessage(error, what),
      columns: "handle, posts_per_month_target, owner_id",
      start: accountStart,
      what: "account",
    },
  );
}

// ---------------------------------------------------------------- checklists

/** A new checklist is not in use yet: that is its own step. */
export async function createTemplate(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(newTemplateSchema, sent);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  return answer(
    await supabase
      .from("qc_templates")
      .insert({
        name: form.data.name,
        applies_to: "content_item",
        items: textToPoints(form.data.points) as never,
        active: false,
      })
      .select("id"),
    "checklist",
    sent.values,
  );
}

export async function saveTemplate(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent: Sent = readForm(formData);
  const form = check(templateSchema, sent);
  if ("state" in form) return form.state;
  const { data } = form;
  return saveChanged<Row<typeof templateStart>>(sent, data, {
    table: "qc_templates",
    base: BASE,
    errorMessage: contentErrorMessage,
    columns: "name, items",
    start: templateStart,
    what: "checklist",
    patch: (changed, row) => ({
      ...(changed.includes("name") ? { name: data.name } : {}),
      ...(changed.includes("points")
        ? { items: textToPoints(data.points, row.items) }
        : {}),
    }),
  });
}

export async function chooseTemplate(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const id = String(formData.get("id"));
  if (!UUID.test(id)) return { error: "Load the page again." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("use_qc_template", { p_id: id });
  return answer({ data: data === true ? [id] : [], error }, "checklist", {});
}
