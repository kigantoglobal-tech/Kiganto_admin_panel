"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "../_lib/form-state";
import { check, readForm, saveChanged, type Sent } from "../_lib/save";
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

/**
 * A property that is taken off or changed takes its numbers with it
 * (private.forget_seo_property), so the page asks first. The answer names what
 * was asked: another change after the question asks again.
 */
function askFirst(
  { values, was }: Sent,
  to: z.output<typeof siteSchema>,
): FormState["ask"] | null {
  const search =
    Boolean(was.gsc_property) && was.gsc_property !== (to.gsc_property ?? "");
  const visits =
    Boolean(was.ga4_property_id) &&
    (was.ga4_property_id !== (to.ga4_property_id ?? "") ||
      was.domain !== to.domain);
  if (!search && !visits) return null;
  const value = [to.domain, to.gsc_property, to.ga4_property_id].join(" ");
  if (values.confirm === value) return null;
  const what = [
    search ? "Search Console's numbers and keyword positions" : null,
    visits ? "Google Analytics' numbers" : null,
  ].filter(Boolean);
  const again =
    (search && to.gsc_property) || (visits && to.ga4_property_id)
      ? "The property that is entered now is read again, 16 months back."
      : "They come back, 16 months at most, only when a property is entered again.";
  return {
    question: `Empty ${what.join(" and ")} for this website? They belong to the property or the address that you change. ${again} Anything older is gone.`,
    value,
  };
}

export async function saveSite(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const sent = readForm(formData);
  const form = check(siteSchema, sent);
  if ("state" in form) return form.state;
  const ask = askFirst(sent, form.data);
  if (ask) return { ask, values: sent.values };
  return saveChanged<Parameters<typeof siteStart>[0]>(sent, form.data, {
    ...FORM,
    table: "seo_sites",
    columns: "domain, gsc_property, ga4_property_id, owner_id",
    start: siteStart,
    what: "website",
    // A property is judged against the website it was typed for, and the
    // question named every property that loses its numbers.
    rests: {
      domain: ["gsc_property", "ga4_property_id"],
      gsc_property: ["domain"],
      ga4_property_id: ["domain"],
    },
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
    columns: "keyword, url, target_position, priority, active",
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
