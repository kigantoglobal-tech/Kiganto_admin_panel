"use server";

import { z } from "zod";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { joinerMessage } from "./JoinerSetupPanel.messages";
import {
  COLUMN_TYPES,
  choiceForSave,
  type ColumnType,
  parseChoice,
  type SheetChoice,
  sheetChoiceSchema,
  type TemplateColumn,
} from "./SheetStep.schema";

/**
 * Step 5 of the joiner panel (P1-T22, docs/09 §8): the template of the role
 * and department, and the saved choice (new or linked sheet, optional columns
 * off, HR's own columns). Saved on the joiner sheet as HR (RLS); the
 * sheets_joiner_step trigger checks it again (G-04). Who makes the sheet is
 * part of the panel's own autosave.
 */

export type StepLoad =
  | {
      ok: true;
      template: { id: string; name: string } | null;
      columns: TemplateColumn[];
      link: string;
      choice: SheetChoice;
    }
  | { ok: false; message: string };
export type StepSave = { ok: true } | { ok: false; message: string };

const loadSchema = z.strictObject({
  setupId: z.guid().nullable(),
  role: z.string().min(1).max(40),
  departmentId: z.guid().nullable(),
});

const saveSchema = z.strictObject({
  setupId: z.guid(),
  link: z.string().trim().max(500),
  choice: sheetChoiceSchema,
});

async function signedIn(): Promise<{ ok: false; message: string } | null> {
  try {
    await requireMe();
    return null;
  } catch (error) {
    if (error instanceof MeUnavailableError) {
      return {
        ok: false,
        message: "Kiganto OS could not check your access. Try again.",
      };
    }
    throw error;
  }
}

const asType = (t: string): ColumnType =>
  (COLUMN_TYPES as readonly string[]).includes(t) ? (t as ColumnType) : "text";

export async function loadSheetStep(input: unknown): Promise<StepLoad> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = loadSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, message: "Pick the role and department first." };
  const { setupId, role, departmentId } = parsed.data;
  const supabase = await createClient();
  let query = supabase
    .from("sheet_templates")
    .select("id, name, department_id")
    .eq("role", role as never)
    .eq("active", true);
  query = departmentId
    ? query.or(`department_id.eq.${departmentId},department_id.is.null`)
    : query.is("department_id", null);
  const [templates, saved] = await Promise.all([
    query,
    setupId
      ? supabase
          .from("joiner_setups")
          .select("sheet_link, sheet_columns")
          .eq("id", setupId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (templates.error || saved.error) {
    return {
      ok: false,
      message: "The sheet template could not be loaded. Try again.",
    };
  }
  // The department's template first, else the role's (sheets.template_for).
  const template =
    (templates.data ?? []).find((t) => t.department_id === departmentId) ??
    (templates.data ?? []).find((t) => t.department_id === null) ??
    null;
  let columns: TemplateColumn[] = [];
  if (template) {
    const cols = await supabase
      .from("sheet_template_columns")
      .select("col_key, label, col_type, required, options")
      .eq("template_id", template.id)
      .order("col_order");
    if (cols.error) {
      return {
        ok: false,
        message: "The sheet template could not be loaded. Try again.",
      };
    }
    columns = (cols.data ?? []).map((c) => ({
      col_key: c.col_key,
      label: c.label,
      col_type: asType(c.col_type),
      required: c.required ?? false,
      options: c.options ?? null,
    }));
  }
  const choice = parseChoice(saved.data?.sheet_columns ?? null);
  const keys = new Set(columns.map((c) => c.col_key));
  return {
    ok: true,
    template: template ? { id: template.id, name: template.name } : null,
    columns,
    link: saved.data?.sheet_link ?? "",
    // A key of another role's template (the role changed) is dropped.
    choice: { ...choice, off: choice.off.filter((k) => keys.has(k)) },
  };
}

export async function saveSheetStep(input: unknown): Promise<StepSave> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ??
        "Check the columns: one does not fit",
    };
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("joiner_setups")
    .update({
      sheet_link: parsed.data.link === "" ? null : parsed.data.link,
      sheet_columns: choiceForSave(parsed.data.choice) as never,
    })
    .eq("id", parsed.data.setupId)
    .select("id");
  if (error) return { ok: false, message: joinerMessage("save", error) };
  if (!data || data.length !== 1)
    return {
      ok: false,
      message: "This joiner sheet can no longer be changed here.",
    };
  return { ok: true };
}
