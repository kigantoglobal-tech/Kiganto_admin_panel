"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "../_lib/form-state";
import { check, readForm, saveChanged } from "../_lib/save";
import { seoErrorMessage } from "./_lib/errors";
import { BASE } from "./_lib/model";
import {
  issueSchema,
  keywordSchema,
  newIssueSchema,
  newKeywordSchema,
  newSiteSchema,
  siteSchema,
} from "./_lib/schema";
import { issueStart, keywordStart, siteStart } from "./_lib/start";

/**
 * SEO writes (docs/02 F13), as the signed-in person: the policies and guards
 * decide who writes what. A form over a stored row saves through saveChanged:
 * only the fields that were changed, and never over somebody else's newer value.
 */

async function add(
  table: "seo_sites" | "seo_keywords" | "seo_issues",
  schema: z.ZodType<Record<string, unknown>>,
  formData: FormData,
  what: string,
): Promise<{ id: string } | { state: FormState }> {
  const sent = readForm(formData);
  const form = check(schema, sent);
  if ("state" in form) return form;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from(table as "seo_issues")
    .insert(form.data as never)
    .select("id")
    .single();
  if (error || !data)
    return {
      state: {
        error:
          error?.code === "42501" && /row-level security/.test(error.message)
            ? `You cannot add a ${what} for this brand. Ask to be added to the brand first.`
            : seoErrorMessage(error, what),
        values: sent.values,
      },
    };
  revalidatePath(BASE, "layout");
  return { id: data.id };
}

export async function createSite(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const made = await add("seo_sites", newSiteSchema, formData, "website");
  if ("state" in made) return made.state;
  redirect(`${BASE}/sites/${made.id}`);
}

export async function addKeyword(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const made = await add("seo_keywords", newKeywordSchema, formData, "keyword");
  return "state" in made ? made.state : { saved: true };
}

export async function addIssue(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const made = await add("seo_issues", newIssueSchema, formData, "issue");
  return "state" in made ? made.state : { saved: true };
}

const FORM = { base: BASE, errorMessage: seoErrorMessage };

export async function saveSite(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(siteSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<Parameters<typeof siteStart>[0]>(sent, form.data, {
    ...FORM,
    table: "seo_sites",
    columns: "domain, gsc_property, ga4_property_id, owner_id",
    start: siteStart,
    what: "website",
    // A property is judged against the website it was typed for.
    rests: { domain: ["gsc_property"], gsc_property: ["domain"] },
  });
}

export async function saveKeyword(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(keywordSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<Parameters<typeof keywordStart>[0]>(sent, form.data, {
    ...FORM,
    table: "seo_keywords",
    columns:
      "keyword, url, target_position, priority, active, current_position",
    start: keywordStart,
    what: "keyword",
    // A position is of one keyword.
    rests: { current_position: ["keyword"] },
  });
}

export async function saveIssue(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(issueSchema, sent);
  if ("state" in form) return form.state;
  return saveChanged<Parameters<typeof issueStart>[0]>(sent, form.data, {
    ...FORM,
    table: "seo_issues",
    columns:
      "title, severity, priority, agreed_for_month, owner_id, due_on, found_on, status, fixed_on",
    start: issueStart,
    what: "issue",
    rests: { status: ["fixed_on"], fixed_on: ["status"] },
  });
}
