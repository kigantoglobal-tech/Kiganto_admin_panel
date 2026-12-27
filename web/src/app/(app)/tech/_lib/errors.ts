import type { DbError } from "@/app/(app)/tasks/_lib/errors";

/**
 * Plain words for a refused AI and Tech write (docs/09 §6). Only the
 * database's own fixed messages (20261226080000_30_tech.sql) become text;
 * anything else gets a general sentence, so no database detail reaches the
 * page (G-06).
 */
const KNOWN: readonly [RegExp, string][] = [
  [
    /looks like a password, key, login or account number/,
    "This text looks like it holds a password, key, login or account number. Take it out; it does not belong in the panel.",
  ],
  [
    /projects\.approver_id/,
    "Choose an approver who can open this project: the Business Head, a head or a Team Lead. Not someone who owns it, has owned it since the approval was asked for, asks for it, or changed its owner or approver.",
  ],
  [
    /needs its internal approval before it is sent/,
    "The proposal needs its internal approval before it is sent. If it changed after the approval, ask for it again.",
  ],
  [
    /was never approved, so it goes back/,
    "This proposal was never approved, so the project goes back to proposal drafting first.",
  ],
  [
    /it changed after this page was opened/,
    "Nothing was decided. The proposal changed after you opened this page. Read the details above again, then decide.",
  ],
  [
    /this is not a next step/,
    "It cannot move to that step from here. Reload the page to see where it is now.",
  ],
  [
    /not waiting for approval any more/,
    "This proposal is not waiting for approval any more. Reload the page.",
  ],
  [
    /its approver or the Business Head decides/,
    "The approver or the Business Head decides. Not someone who has owned the project since the approval was asked for, asked for it, or changed the owner or approver.",
  ],
  [
    /only AI and Tech projects have the proposal steps/,
    "Only AI and Tech projects start with a proposal. Choose another start.",
  ],
  [
    /a project starts at proposal drafting or at planning/,
    "An AI or Tech project starts at proposal drafting or at planning.",
  ],
  [/projects\.department_id: choose/, "Choose a department."],
  [/proposal\.note: write/, "Say what to change."],
  [/health_reason: write/, "Say why the project is amber or red."],
  [
    /projects\.owner_id/,
    "Choose an owner who works here and delivers projects.",
  ],
  [/target_end_on/, "The target end is on or after the start."],
  [
    /Team Lead confirms the documentation/,
    "Only the Team Lead confirms the documentation.",
  ],
  [
    /accepts it or asks for changes/,
    "The Team Lead or the Account Manager accepts a milestone. Not someone who handed it in or has owned the project since.",
  ],
  [
    /due day of an accepted milestone/,
    "This milestone was accepted meanwhile, so its due day does not change any more.",
  ],
  [
    /only the Team Lead cancels a milestone/,
    "Only the Team Lead cancels a milestone or marks it missed.",
  ],
  [
    /gives a defect to someone else/,
    "Your Team Lead gives a defect to someone else. You can take it yourself or leave the fixer empty.",
  ],
  [
    /choose someone who can open the project/,
    "Choose a fixer who can open this project. Add them to it first.",
  ],
  [
    /change only while it is open/,
    "The severity and the day it was reported change only while the defect is open.",
  ],
  [/defects\.reported_on/, "The day it was reported is today or earlier."],
  [
    /defects\.resolved_on: a day/,
    "The day it was fixed is between the day it was reported and today.",
  ],
  [
    /closes a defect and opens a closed one/,
    "Only the Team Lead closes a defect or opens a closed one again.",
  ],
  [
    /released_at/,
    "Add a release once it is out: the time is not in the future.",
  ],
  [
    /incidents: the times|evaluations\.run_at/,
    "The time is not in the future.",
  ],
  [
    /incidents_restored_after_started/,
    "It was restored after it started. Check the two times.",
  ],
  [
    /: the Team Lead|: once restored, the Team Lead/,
    "Only the Team Lead changes this. Ask them to correct it.",
  ],
  [/at most \d+ characters/, "One of the texts is too long. Shorten it."],
];

export function techErrorMessage(error: DbError | null): string {
  const text = error?.message ?? "";
  for (const [pattern, words] of KNOWN) if (pattern.test(text)) return words;
  if (error?.code === "42501")
    return "You cannot make this change on this project. Ask its Team Lead.";
  if (error?.code === "22023" || error?.code === "23514")
    return "Some details are missing or not valid. Check the form and try again.";
  return "The change could not be saved. Try again in a moment.";
}
