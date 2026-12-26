"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { ENUM_VALUES } from "@/lib/enums";
import { isUuid } from "@/lib/deeplink";
import { createClient } from "@/lib/supabase/server";
import { brandErrorMessage, isHttpsAddress } from "./_lib/brand";

/**
 * Brand writes (docs/02 F7), as the signed-in person: the policies on brands,
 * brand_contacts, brand_members and brand_links decide (docs/04 §3). Nothing
 * is deleted (G-02): a membership ends with to_date, a contact or link is
 * archived.
 */

export interface BrandFormState {
  error?: string;
  fields?: Record<string, string>;
  values?: Record<string, string>;
  saved?: boolean;
  /** The brand that was just added. */
  created?: { slug: string; name: string };
}

const id = z.string().refine(isUuid, "Choose from the list.");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date.");
/** Empty, or not in the form at all (the reason of a green brand), is null. */
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters.`)
    .optional()
    .transform((value) => value || null);
const tick = z
  .literal("on")
  .optional()
  .transform((value) => value === "on");

const healthSchema = z
  .object({
    brand_id: id,
    health: z.enum(ENUM_VALUES.health, "Choose green, amber or red."),
    reason: optional(500),
  })
  .refine((v) => v.health === "green" || v.reason !== null, {
    path: ["reason"],
    message: "Say why the brand is amber or red.",
  });

const brandFields = {
  name: z.string().trim().min(1, "Enter the brand's name.").max(200),
  client_since: z
    .union([z.literal(""), day], "Pick a date.")
    .transform((value) => value || null),
  notes: optional(10000),
};
const newBrandSchema = z.object({
  ...brandFields,
  account_manager_id: id,
  kind: z.enum(ENUM_VALUES.brand_kind, "Choose client or internal."),
});
/** Without account_manager_id: the form of someone who does not set it. */
const brandSchema = z.object({
  ...brandFields,
  id,
  seen: z.string().min(1),
  account_manager_id: id.optional(),
});

const contactSchema = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(200),
  designation: optional(200),
  email: optional(320).refine(
    (v) => v === null || z.email().safeParse(v).success,
    "Enter a full email address.",
  ),
  phone: optional(40).refine(
    (v) => v === null || /^\+?[\d\s()-]{6,}$/.test(v),
    "Enter a phone number.",
  ),
  is_primary: tick,
  is_decision_maker: tick,
  is_billing: tick,
  is_approver: tick,
  receives_daily_report: tick,
  whatsapp_opt_in: tick,
});

const memberSchema = z.object({
  brand_id: id,
  person_id: id,
  role_on_brand: z.enum(ENUM_VALUES.member_role, "Choose a role."),
  from_date: day,
});

const linkSchema = z.object({
  kind: z.enum(ENUM_VALUES.link_kind, "Choose a platform."),
  label: optional(100),
  url: z
    .string()
    .trim()
    .max(2000, "At most 2000 characters.")
    .refine(
      isHttpsAddress,
      "Use a full https address with no user name or password in it.",
    ),
});

function read(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !name.startsWith("$"))
      values[name] = value;
  return values;
}

function invalid(
  error: z.ZodError,
  values: Record<string, string>,
): BrandFormState {
  const fields: Record<string, string> = {};
  for (const issue of error.issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  return { fields, values };
}

/** The outcome of a write that returns the changed ids: none means RLS let nothing through. */
function outcome(
  result: {
    data: unknown[] | null;
    error: { code?: string; message?: string } | null;
  },
  values: Record<string, string>,
): BrandFormState {
  if (result.error) return { error: brandErrorMessage(result.error), values };
  if (!result.data?.length)
    return { error: brandErrorMessage({ code: "42501" }), values };
  revalidatePath("/brands", "layout");
  return { saved: true };
}

/** Adds a brand. The database refuses who may not, and makes the address from the name. */
export async function createBrand(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = newBrandSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brands")
    // No health: nobody has reviewed it yet (G-10). An empty slug: the database fills it.
    .insert({ ...parsed.data, slug: "", health: null })
    .select("slug, name")
    .single();
  if (error) return { error: brandErrorMessage(error), values };
  revalidatePath("/brands", "layout");
  return {
    saved: true,
    created: { slug: data.slug as string, name: data.name as string },
  };
}

/** Changes the brand's own fields, but only while it is still the brand the person was shown. */
export async function saveBrand(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = brandSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { id: brandId, seen, ...fields } = parsed.data;
  const supabase = await createClient();
  const result = await supabase
    .from("brands")
    .update(fields)
    .eq("id", brandId)
    .eq("updated_at", seen)
    .select("id");
  if (!result.error && !result.data?.length)
    return {
      error:
        "Nothing was changed. Someone else changed this brand while this form was open, or you cannot change it. Copy what you typed, reload the page and try again.",
      values,
    };
  return outcome(result, values);
}

/** Archives a contact, or brings it back (public.set_brand_contact_archived). Never a delete (G-02). */
export async function setContactArchived(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = z
    .object({
      id,
      archived: z.enum(["true", "false"]),
      next_primary: id.optional(),
      leave_none: tick,
    })
    .safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_brand_contact_archived", {
    p_contact_id: parsed.data.id,
    p_archived: parsed.data.archived === "true",
    p_next_primary_id: parsed.data.next_primary ?? null,
    p_leave_none: parsed.data.leave_none,
  });
  if (error) return { error: brandErrorMessage(error), values };
  revalidatePath("/brands", "layout");
  return { saved: true };
}

/** Archives a link, or brings it back. */
export async function setLinkArchived(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = z
    .object({ id, archived: z.enum(["true", "false"]) })
    .safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_brand_link_archived", {
    p_link_id: parsed.data.id,
    p_archived: parsed.data.archived === "true",
  });
  if (error) return { error: brandErrorMessage(error), values };
  revalidatePath("/brands", "layout");
  return { saved: true };
}

/** The weekly health review: colour, and a reason for amber or red (public.set_brand_health stamps it). */
export async function reviewHealth(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = healthSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_brand_health", {
    p_brand_id: parsed.data.brand_id,
    p_health: parsed.data.health,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: brandErrorMessage(error), values };
  revalidatePath("/brands", "layout");
  return { saved: true };
}

/** Adds a contact, or changes one when `id` is given. */
export async function saveContact(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = contactSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const supabase = await createClient();
  if (isUuid(values.id)) {
    // The day consent was given stays while the box stays ticked.
    const { data: before, error } = await supabase
      .from("brand_contacts")
      .select("whatsapp_opt_in, whatsapp_opt_in_at")
      .eq("id", values.id)
      .maybeSingle();
    if (error) return { error: brandErrorMessage(error), values };
    const consent = !parsed.data.whatsapp_opt_in
      ? null
      : before?.whatsapp_opt_in && before.whatsapp_opt_in_at
        ? before.whatsapp_opt_in_at
        : new Date().toISOString();
    return outcome(
      await supabase
        .from("brand_contacts")
        .update({ ...parsed.data, whatsapp_opt_in_at: consent })
        .eq("id", values.id)
        .select("id"),
      values,
    );
  }
  if (!isUuid(values.brand_id))
    return { error: brandErrorMessage(null), values };
  return outcome(
    await supabase
      .from("brand_contacts")
      .insert({
        ...parsed.data,
        brand_id: values.brand_id,
        whatsapp_opt_in_at: parsed.data.whatsapp_opt_in
          ? new Date().toISOString()
          : null,
      })
      .select("id"),
    values,
  );
}

/** Puts a person on the brand, for their own department. */
export async function addMember(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = memberSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const supabase = await createClient();
  const { data: person, error } = await supabase
    .from("people")
    .select("department_id")
    .eq("id", parsed.data.person_id)
    .maybeSingle();
  if (error) return { error: brandErrorMessage(error), values };
  if (!person)
    return { fields: { person_id: "Choose from the list." }, values };
  return outcome(
    await supabase
      .from("brand_members")
      .insert({ ...parsed.data, department_id: person.department_id })
      .select("id"),
    values,
  );
}

/**
 * Ends a membership on a day; the row stays as history. With `ended`, the
 * last day already set is corrected, but only while it is still the one the
 * person was shown. Either way the policy decides who (docs/04 §3 note 4).
 */
export async function endMember(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = z
    .object({ id, to_date: day, ended: day.optional() })
    .safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const supabase = await createClient();
  const row = supabase
    .from("brand_members")
    .update({ to_date: parsed.data.to_date })
    .eq("id", parsed.data.id);
  const result = await (
    parsed.data.ended
      ? row.eq("to_date", parsed.data.ended)
      : row.is("to_date", null)
  ).select("id");
  if (!result.error && !result.data?.length)
    return {
      error:
        "Nothing was changed. Someone else may have changed this last day, or you cannot change this person. Reload the page and check.",
      values,
    };
  return outcome(result, values);
}

/** Adds a link, or changes one when `id` is given. */
export async function saveLink(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = linkSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const supabase = await createClient();
  if (isUuid(values.id))
    return outcome(
      await supabase
        .from("brand_links")
        .update(parsed.data)
        .eq("id", values.id)
        .select("id"),
      values,
    );
  if (!isUuid(values.brand_id))
    return { error: brandErrorMessage(null), values };
  return outcome(
    await supabase
      .from("brand_links")
      .insert({ ...parsed.data, brand_id: values.brand_id })
      .select("id"),
    values,
  );
}
