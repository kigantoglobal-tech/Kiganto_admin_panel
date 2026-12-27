"use server";

import { revalidatePath } from "next/cache";
import {
  CHANGED,
  type DbError,
  type Saved,
  salesErrorMessage,
  type Values,
} from "@/app/(app)/sales/_lib/errors";
import { saveCallRow } from "@/app/(app)/sales/_lib/save-call";
import { fieldErrors, reviewSchema } from "@/app/(app)/sales/_lib/schema";
import { requireMe } from "@/lib/auth/require-me";
import { onceId } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";

/**
 * Account reviews (docs/02 F7), as the signed-in person: the policies on
 * calls decide who may (whoever edits the brand). A time that is over is a
 * review that was held; it clears the renewal alert and moves the next one. A
 * time still to come is a plan, with a meeting in the calendar.
 */

const NOT_HERE = "You cannot record reviews on this brand.";

function refused(error: DbError): Saved {
  const message = salesErrorMessage(error);
  return {
    ok: false,
    error: message.includes("this deal") ? NOT_HERE : message,
  };
}

function refresh() {
  revalidatePath("/brands", "layout");
  revalidatePath("/calendar");
  revalidatePath("/billing");
}

/** Adds a review (`reviewId` null), or writes up or moves one. */
export async function saveReview(
  brandId: string,
  reviewId: string | null,
  values: Values,
  base: string | null,
): Promise<Saved> {
  const me = await requireMe();
  const parsed = reviewSchema.safeParse(values);
  if (!parsed.success) {
    const fields = fieldErrors(parsed.error.issues);
    return {
      ok: false,
      error: Object.values(fields)[0] ?? "Check the form.",
      fields,
    };
  }
  const { at, summary, next_action } = parsed.data;
  const held = Date.parse(at) <= Date.now();
  const db = await createClient();
  let call: Record<string, unknown>;
  if (reviewId === null) {
    call = {
      brand_id: brandId,
      kind: "account_review",
      owner_id: me.person.id,
      scheduled_at: at,
      notes: summary ? { summary } : null,
    };
  } else {
    if (base === null) return { ok: false, error: CHANGED };
    const now = await db
      .from("calls")
      .select("status, notes")
      .eq("id", reviewId)
      .eq("brand_id", brandId)
      .eq("kind", "account_review")
      .maybeSingle();
    if (now.error) return refused(now.error);
    if (!now.data) return { ok: false, error: NOT_HERE };
    if (now.data.status === "completed" && !held) {
      const message =
        "This review was held, so its day cannot be in the future.";
      return { ok: false, error: message, fields: { at: message } };
    }
    call = {
      // The planned time stays beside the time it was held.
      ...(held ? {} : { scheduled_at: at }),
      notes: { ...(now.data.notes as object | null), summary },
    };
  }
  const result = await saveCallRow(
    db,
    reviewId ?? onceId(values).id ?? null,
    {
      ...call,
      status: held ? "completed" : "scheduled",
      held_at: held ? at : null,
      next_action,
    },
    base,
    values,
    refused,
  );
  if ("failed" in result) {
    if (!result.failed.ok && result.failed.error === CHANGED) refresh();
    return result.failed;
  }
  refresh();
  return {
    ok: true,
    message:
      (held
        ? "Account review recorded."
        : "Account review planned. It is in the calendar too.") +
      (result.note ?? ""),
    base: result.base,
  };
}

/** Calls off a planned review, or takes back one that was recorded by mistake. It is kept (G-02). */
export async function cancelReview(
  reviewId: string,
  base: string,
): Promise<Saved> {
  await requireMe();
  const result = await saveCallRow(
    await createClient(),
    reviewId,
    { status: "cancelled" },
    base,
    {},
    refused,
  );
  refresh();
  if ("failed" in result) return result.failed;
  return { ok: true, message: "Account review taken off." };
}
