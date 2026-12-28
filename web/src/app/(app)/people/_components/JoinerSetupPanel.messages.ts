/**
 * What the joiner panel and the setup request card say when the database
 * refuses (P1-T21). The triggers and RPCs raise plain sentences (22023 for a
 * value that does not fit, 42501 for a rule) and those are shown as they are.
 * Anything else becomes a fixed sentence per action, so no database detail
 * reaches the page (G-06).
 */

export type JoinerAction =
  | "save"
  | "check"
  | "create"
  | "cancel"
  | "tick"
  | "decide"
  | "load"
  | "private"
  | "approve";

const FAILED: Readonly<Record<JoinerAction, string>> = {
  save: "The draft could not be saved. Your typing is kept; try again.",
  check: "The email could not be checked just now.",
  create: "The joiner could not be created. Nothing was changed; try again.",
  cancel: "The joiner sheet could not be cancelled. Try again.",
  tick: "The item could not be ticked. Try again.",
  decide: "The decision could not be saved. Try again.",
  load: "This request could not be loaded.",
  private: "The private details could not be saved. Try again.",
  approve: "The decision on the joiner sheet could not be saved. Try again.",
};

const REFUSED: Readonly<Record<JoinerAction, string>> = {
  save: "Only HR fills in joiner sheets.",
  check: "Only HR adds new joiners.",
  create: "Only HR creates new joiners.",
  cancel: "Only HR cancels joiner sheets.",
  tick: "You cannot tick this item.",
  decide: "You cannot decide this request.",
  load: "You cannot open this request.",
  private: "Only HR adds the private details.",
  approve: "You cannot decide this joiner sheet.",
};

/** Database texts that are not written for people. */
const TECHNICAL =
  /row-level security|permission denied|violates|constraint|relation|column|function|syntax|null value|duplicate key/i;

/** What create_joiner and decide_joiner_setup raise for a sheet with another version than the caller saw. */
export const CHANGED_MEANWHILE = "55000";

export interface DatabaseError {
  code?: string | null;
  message?: string | null;
}

export function joinerMessage(
  action: JoinerAction,
  error: DatabaseError,
): string {
  const code = error.code ?? "";
  const text = (error.message ?? "").trim();
  console.warn(`[joiners] ${action}: ${code || "no code"}`);
  if (code === "23505") {
    return action === "save"
      ? "Another joiner sheet already uses this email"
      : action === "create"
        ? "This email or employee code already belongs to someone"
        : FAILED[action];
  }
  if (
    (code === "22023" || code === "42501" || code === CHANGED_MEANWHILE) &&
    text !== "" &&
    !TECHNICAL.test(text)
  ) {
    return text;
  }
  if (code === "42501") return REFUSED[action];
  return FAILED[action];
}
