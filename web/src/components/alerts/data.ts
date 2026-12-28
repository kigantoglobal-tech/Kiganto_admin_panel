import { taskErrorMessage } from "@/app/(app)/tasks/_lib/errors";
import type { AppRole, EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/browser";
import {
  type AlertAction,
  alertErrorMessage,
  type AlertDetails,
} from "./model";
import {
  type AlertSubject,
  readSubjectsOfIds,
  wholeTitle,
} from "./subject-names";

/**
 * Every read and write of the alert window, in the browser, as the signed-in
 * person (publishable key and the session, G-05), like the remark window. The
 * database decides which alerts exist for them and what they may do.
 */

export class AlertsError extends Error {
  override name = "AlertsError";
}

type Failure = { code?: string | null; message?: string | null };

// The functions of 20261226220000_10_alert_window: jsonb, so their shape is written in model.ts, not generated.
async function call<T>(name: string, args: Record<string, unknown>) {
  const db = createClient() as unknown as {
    rpc: (
      name: string,
      args: Record<string, unknown>,
    ) => PromiseLike<{ data: unknown; error: Failure | null }>;
  };
  const { data, error } = await db.rpc(name, args);
  return { data: data as T, error };
}

/** The name of a brand never keeps an alert from showing: without it the alert has its own title. */
async function subjects(
  ids: readonly string[],
): Promise<ReadonlyMap<string, AlertSubject>> {
  try {
    return await readSubjectsOfIds(createClient(), ids);
  } catch {
    return new Map();
  }
}

/** With its brand and task in the title, as the lists have it. */
async function named(alert: AlertDetails | null): Promise<AlertDetails | null> {
  if (!alert) return null;
  const title = wholeTitle(
    alert.title,
    (await subjects([alert.id])).get(alert.id),
  );
  return { ...alert, title };
}

/** Everything the window shows, or null: not shared with this person, or it does not exist (the same answer). */
export async function loadAlert(id: string): Promise<AlertDetails | null> {
  const { data, error } = await call<AlertDetails | null>("alert_window", {
    p_alert_id: id,
  });
  if (error) throw new AlertsError("This alert could not be loaded.");
  return named(data ?? null);
}

/** `done` is false when someone else changed the alert since `seen`: nothing was done. */
export async function actOnAlert(input: {
  id: string;
  seen: string;
  action: AlertAction;
  note?: string;
  until?: Date;
  ownerId?: string;
}): Promise<{ done: boolean; alert: AlertDetails | null }> {
  const { data, error } = await call<{
    done: boolean;
    alert: AlertDetails | null;
  }>("alert_window_act", {
    p_alert_id: input.id,
    p_seen: input.seen,
    p_action: input.action,
    p_note: input.note ?? null,
    p_until: input.until?.toISOString() ?? null,
    p_owner: input.ownerId ?? null,
  });
  if (error || !data) throw new AlertsError(alertErrorMessage(error));
  return { ...data, alert: await named(data.alert) };
}

export interface HandoverPerson {
  person_id: string;
  person_name: string;
  role: AppRole;
}

export async function loadHandoverPeople(
  id: string,
): Promise<HandoverPerson[]> {
  const { data, error } = await call<HandoverPerson[] | null>(
    "alert_handover_people",
    { p_alert_id: id },
  );
  if (error) throw new AlertsError("The list of people could not be loaded.");
  return data ?? [];
}

/** A task from the alert, or the one it already has (`created` false). */
export async function makeAlertTask(input: {
  id: string;
  title: string;
  description: string;
  assigneeId: string | null;
  due: Date | null;
}): Promise<{ created: boolean }> {
  const { data, error } = await call<{ created: boolean }[] | null>(
    "alert_make_task",
    {
      p_alert_id: input.id,
      p_title: input.title,
      p_description: input.description || null,
      p_assignee_id: input.assigneeId,
      p_due_at: input.due?.toISOString() ?? null,
    },
  );
  if (error || !data?.[0]) {
    const own = alertErrorMessage(error);
    throw new AlertsError(
      /tasks?[:_]/.test(error?.message ?? "") && error
        ? taskErrorMessage(error)
        : own,
    );
  }
  return data[0];
}

export interface MyAlertRow {
  id: string;
  severity: EnumValue<"severity">;
  state: EnumValue<"alert_state">;
  title: string;
  detail: string;
  first_seen_at: string;
  snoozed_until: string | null;
  owner_id: string;
  owner_name: string;
  why: "owner" | "escalated" | "cover";
}

/** The Inbox's Alerts tab (docs/03 §5): what I own, what was escalated to me, what I cover. */
export async function loadMyAlertRows(): Promise<MyAlertRow[]> {
  const { data, error } = await call<MyAlertRow[] | null>("my_alerts", {});
  if (error) throw new AlertsError("Your alerts could not be loaded.");
  const names = await subjects((data ?? []).map((row) => row.id));
  return (data ?? []).map((row) => ({
    ...row,
    title: wholeTitle(row.title, names.get(row.id)),
  }));
}
