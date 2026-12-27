/**
 * What the access pages say when the database refuses (P1-T17). The guards
 * and RPCs raise plain sentences written for people (22023 for a value that
 * does not fit, 42501 for a rule), and those are shown as they are. Anything
 * else (a policy's own text, a constraint name, a server fault) becomes a
 * fixed sentence per action, so no database detail reaches the page (G-06).
 */

export type ActionResult = { ok: true } | { ok: false; message: string };

export type AccessAction =
  "request" | "withdraw" | "decide" | "revoke" | "delegate" | "end";

const REFUSED: Readonly<Record<AccessAction, string>> = {
  request: "You cannot ask for access to this.",
  withdraw: "Only the person who asked can withdraw a request.",
  decide: "You cannot decide this request.",
  revoke: "You cannot revoke this access.",
  delegate:
    "You cannot set up this delegation. You can delegate your own work; HR, the Founder and the Business Head can set it up for others.",
  end: "You cannot end this delegation.",
};

const FAILED: Readonly<Record<AccessAction, string>> = {
  request: "Your request could not be sent. Try again.",
  withdraw: "The request could not be withdrawn. Try again.",
  decide: "The decision could not be saved. Try again.",
  revoke: "The access could not be revoked. Try again.",
  delegate: "The delegation could not be saved. Try again.",
  end: "The delegation could not be ended. Try again.",
};

/** Database texts that are not written for people. */
const TECHNICAL =
  /row-level security|permission denied|violates|constraint|relation|column|function|syntax|null value/i;

export interface DatabaseError {
  code?: string | null;
  message?: string | null;
}

export function messageFor(action: AccessAction, error: DatabaseError): string {
  const code = error.code ?? "";
  const text = (error.message ?? "").trim();
  if (code === "23505") {
    return action === "request"
      ? "You already asked for access to this; it is waiting for a decision"
      : FAILED[action];
  }
  if (
    (code === "22023" || code === "42501") &&
    text !== "" &&
    !TECHNICAL.test(text)
  ) {
    return text;
  }
  if (code === "42501") return REFUSED[action];
  return FAILED[action];
}

export function resultFromError(
  action: AccessAction,
  error: DatabaseError,
): ActionResult {
  console.warn(`[access] ${action}: ${error.code || "no code"}`);
  return { ok: false, message: messageFor(action, error) };
}
